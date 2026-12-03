import {
  MessageChannelMain,
  type IpcMain,
  type IpcMainInvokeEvent,
  type WebContents,
} from "electron";
import type { RuntimePublicationDelivery } from "../workspace/native-runtime-controller-transport.ts";
import { ProjectError } from "../contracts/project.ts";
import { commandResult } from "../commands/command-result.ts";
import { IPC_CHANNELS } from "./contracts.ts";
import {
  RuntimePublicationPortOwner,
  type PublicationPortOptions,
  type PublicationPortTerminal,
} from "./runtime-publication-port-owner.ts";

type Workspace = {
  lifetimeSignal: AbortSignal;
  refreshRuntimePublication(): void;
};
export function registerRuntimePublicationPort(
  ipc: Pick<IpcMain, "handle">,
  rendererUrl: string,
  current: () => {
    sender: WebContents | undefined;
    root: string | undefined;
    workspace: Workspace | undefined;
  },
  options: PublicationPortOptions = {},
) {
  let active:
    | { id: string; sender: WebContents; owner: RuntimePublicationPortOwner }
    | undefined;
  let lastRetired: (PublicationPortTerminal & { id: string }) | undefined;
  let bridge:
    | {
        sender: WebContents;
        frame: NonNullable<IpcMainInvokeEvent["senderFrame"]>;
      }
    | undefined;
  const watched = new WeakSet<WebContents>();
  const authenticate = (event: IpcMainInvokeEvent) => {
    const state = current(),
      frame = event.senderFrame;
    if (
      event.sender !== state.sender ||
      !frame ||
      frame !== event.sender.mainFrame ||
      frame.isDestroyed() ||
      frame.detached ||
      frame.url !== rendererUrl
    )
      throw new ProjectError(
        "STUDIO_IPC_SENDER_REJECTED",
        "Runtime publication port requires the active Studio main frame.",
      );
    return state;
  };
  const retire = (sender: WebContents, reason: string) => {
    if (bridge?.sender === sender) bridge = undefined;
    if (active?.sender === sender) active.owner.close(reason);
  };
  const watch = (sender: WebContents) => {
    if (watched.has(sender)) return;
    watched.add(sender);
    sender.on("destroyed", () => retire(sender, "RUNTIME_PORT_WINDOW_CLOSED"));
    sender.on("render-process-gone", () =>
      retire(sender, "RUNTIME_PORT_RENDERER_GONE"),
    );
    sender.on("did-start-navigation", (details) => {
      if (
        details.isMainFrame &&
        (!details.isSameDocument || details.url !== rendererUrl)
      )
        retire(sender, "RUNTIME_PORT_NAVIGATION");
    });
  };
  ipc.handle(
    IPC_CHANNELS.workspaceRuntimeBridgeWatch,
    (event, requested: unknown) =>
      commandResult(() => {
        authenticate(event);
        if (typeof requested !== "boolean")
          throw new ProjectError(
            "RUNTIME_BRIDGE_DEMAND",
            "Invalid runtime bridge subscription demand.",
          );
        if (requested) {
          bridge = { sender: event.sender, frame: event.senderFrame! };
          watch(event.sender);
        } else if (bridge?.frame === event.senderFrame) bridge = undefined;
      }),
  );
  ipc.handle(
    IPC_CHANNELS.workspaceRuntimePortOpen,
    (event, id: unknown, root: unknown) =>
      commandResult(() => {
        const state = authenticate(event),
          workspace = state.workspace;
        if (typeof id !== "string" || !/^[0-9a-f-]{36}$/u.test(id))
          throw new ProjectError(
            "RUNTIME_PORT_ID",
            "Invalid runtime subscription ID.",
          );
        if (
          !workspace ||
          !state.root ||
          root !== state.root ||
          workspace.lifetimeSignal.aborted
        )
          throw new ProjectError(
            "RUNTIME_PORT_STALE",
            "Runtime publication workspace changed.",
          );
        active?.owner.close("RUNTIME_PORT_REPLACED");
        const sender = event.sender,
          frame = event.senderFrame!;
        const { port1, port2 } = new MessageChannelMain();
        const abort = () => owner.close("RUNTIME_PORT_WORKSPACE_CLOSED");
        const owner = new RuntimePublicationPortOwner(
          port1,
          {
            alive: () => {
              const now = current();
              return (
                now.sender === sender &&
                now.workspace === workspace &&
                now.root === root &&
                !sender.isDestroyed() &&
                !workspace.lifetimeSignal.aborted &&
                !frame.isDestroyed() &&
                !frame.detached &&
                frame === sender.mainFrame &&
                frame.url === rendererUrl
              );
            },
            refresh: () => workspace.refreshRuntimePublication(),
            retired: (reason, terminal) => {
              lastRetired = { id, ...terminal };
              workspace.lifetimeSignal.removeEventListener("abort", abort);
              if (active?.owner === owner) active = undefined;
              if (!frame.isDestroyed() && !frame.detached) {
                try {
                  frame.send(IPC_CHANNELS.workspaceRuntimePortClosed, {
                    id,
                    reason,
                  });
                } catch {
                  /* Retired frames cannot receive a terminal notification. */
                }
              }
            },
          },
          options,
        );
        active = { id, sender, owner };
        workspace.lifetimeSignal.addEventListener("abort", abort, {
          once: true,
        });
        watch(sender);
        try {
          frame.postMessage(IPC_CHANNELS.workspaceRuntimePortReady, { id }, [
            port2,
          ]);
        } catch (error) {
          port2.close();
          owner.close("RUNTIME_PORT_HANDOFF_FAILED");
          throw error;
        }
      }),
  );
  ipc.handle(IPC_CHANNELS.workspaceRuntimePortClose, (event, id: unknown) =>
    commandResult(() => {
      authenticate(event);
      const owned = active;
      if (owned && owned.id === id && owned.sender === event.sender)
        owned.owner.close("RUNTIME_PORT_CANCELLED");
    }),
  );
  return {
    get work() {
      return active
        ? { active: true, ...active.owner.work, lastRetired }
        : { active: false, lastRetired };
    },
    publishBridge(delivery: RuntimePublicationDelivery) {
      const owned = bridge;
      if (!owned) return;
      if (
        current().sender !== owned.sender ||
        owned.sender.isDestroyed() ||
        owned.frame !== owned.sender.mainFrame ||
        owned.frame.isDestroyed() ||
        owned.frame.detached ||
        owned.frame.url !== rendererUrl
      ) {
        bridge = undefined;
        return;
      }
      owned.sender.send(IPC_CHANNELS.workspaceRuntimeState, delivery);
    },
    publish(delivery: RuntimePublicationDelivery) {
      active?.owner.publish(delivery);
    },
  };
}
