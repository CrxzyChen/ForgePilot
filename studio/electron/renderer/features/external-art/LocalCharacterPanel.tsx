import { useEffect, useRef, useState } from 'react';
import { UserRound } from 'lucide-react';
import {
  DEFAULT_MPFB_CHARACTER_SPEC,
  MPFB_CHARACTER_NAME_PATTERN,
  type ExternalArtJob,
  type ExternalArtProbe,
  type MpfbCharacterSpec,
} from '../../../../contracts/external-art.ts';
import type { CommandResult } from '../../../../contracts/commands/result.ts';
import './external-art.css';

const unwrap = <T,>(result: CommandResult<T>): T => {
  if (!result.ok) throw Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
};
const active = (job: ExternalArtJob) =>
  job.status === 'running' || job.status === 'validating';
const statuses: Record<ExternalArtJob['status'], string> = {
  running: '正在制作',
  validating: '正在校验',
  awaitingReview: '待审阅',
  failed: '制作失败',
  cancelled: '已取消',
};
const controls = [
  { key: 'gender', label: '性别形态', ends: '女性 — 男性' },
  { key: 'age', label: '年龄形态', ends: '年轻 — 年长' },
  { key: 'height', label: '身高形态', ends: '较矮 — 较高' },
  { key: 'weight', label: '体重形态', ends: '纤细 — 丰满' },
  { key: 'muscle', label: '肌肉形态', ends: '柔和 — 健壮' },
] as const;

type Props = {
  projectRoot: string;
  onReview: (jobId: string, candidateId: string) => Promise<void>;
};

export function LocalCharacterPanel(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="local-character-tool"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <UserRound />
        本地人物制作
      </summary>
      {open && <CharacterForm key={props.projectRoot} {...props} />}
    </details>
  );
}

/** The host owns jobs; this projection polls only while a visible job is active. */
function CharacterForm({ projectRoot, onReview }: Props) {
  const [spec, setSpec] = useState<MpfbCharacterSpec>({
    ...DEFAULT_MPFB_CHARACTER_SPEC,
  });
  const [probe, setProbe] = useState<ExternalArtProbe | null>(null);
  const [configured, setConfigured] = useState(false);
  const [jobs, setJobs] = useState<ExternalArtJob[]>([]);
  const [jobsKnown, setJobsKnown] = useState(false);
  const [busy, setBusy] = useState<string | null>('load');
  const [error, setError] = useState('');
  const [pollError, setPollError] = useState('');
  const owner = useRef(0);
  const pending = useRef(false);
  const hasActive = jobs.some(active);
  const validName = MPFB_CHARACTER_NAME_PATTERN.test(spec.name);

  useEffect(() => {
    const epoch = ++owner.current;
    void Promise.all([
      window.aiGameStudio.externalArt.getConfig(),
      window.aiGameStudio.externalArt.listJobs(projectRoot),
    ])
      .then(([config, listed]) => {
        if (epoch !== owner.current) return;
        const value = unwrap(config);
        setConfigured(
          !!(
            value.blenderExecutable &&
            value.mpfbAddonPath &&
            value.mpfbAssetsPath
          ),
        );
        setJobs(unwrap(listed));
        setJobsKnown(true);
        setBusy(null);
      })
      .catch((reason) => {
        if (epoch !== owner.current) return;
        setError(reason instanceof Error ? reason.message : String(reason));
        setPollError('尚未读到完整本地任务状态，请重新读取。');
        setBusy(null);
      });
    return () => {
      owner.current = epoch + 1;
    };
  }, [projectRoot]);

  useEffect(() => {
    if (!hasActive || pollError) return;
    const epoch = owner.current;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const listed = unwrap(
          await window.aiGameStudio.externalArt.listJobs(projectRoot),
        );
        if (stopped || epoch !== owner.current) return;
        setJobs(listed);
        if (listed.some(active)) timer = setTimeout(() => void poll(), 1500);
      } catch (reason) {
        if (!stopped && epoch === owner.current)
          setPollError(
            reason instanceof Error ? reason.message : String(reason),
          );
      }
    };
    timer = setTimeout(() => void poll(), 1500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [hasActive, pollError, projectRoot]);

  const run = async (
    action: string,
    operation: (current: () => boolean) => Promise<void>,
  ) => {
    if (pending.current) return;
    pending.current = true;
    const epoch = owner.current;
    const current = () => epoch === owner.current;
    setBusy(action);
    setError('');
    try {
      await operation(current);
    } catch (reason) {
      if (current())
        setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      pending.current = false;
      if (current()) setBusy(null);
    }
  };
  const replace = (job: ExternalArtJob) =>
    setJobs((current) => [
      job,
      ...current.filter((item) => item.id !== job.id),
    ]);
  const check = () =>
    run('probe', async (current) => {
      setProbe(null);
      const result = unwrap(await window.aiGameStudio.externalArt.probe());
      if (current()) {
        setProbe(result);
        setConfigured(result.state !== 'not-configured');
      }
    });
  const start = () =>
    run('start', async (current) => {
      if (
        !validName ||
        !jobsKnown ||
        pollError ||
        hasActive ||
        probe?.state !== 'ready'
      )
        return;
      const job = unwrap(
        await window.aiGameStudio.externalArt.start({
          projectRoot,
          spec: { ...spec },
        }),
      );
      if (current()) {
        replace(job);
        setPollError('');
      }
    });

  return (
    <section
      className="asset-generation-form"
      aria-label="MPFB 人物制作"
      aria-busy={!!busy}
    >
      <small>
        Blender ＋ MPFB2 · 本机制作，保留源工程。生成结果先进入候选审阅。
      </small>
      <button
        type="button"
        data-action="character-probe"
        disabled={!!busy || hasActive}
        onClick={() => void check()}
      >
        {busy === 'probe' ? '正在检测制作工具…' : '检测制作工具'}
      </button>
      <output
        className="external-art-status"
        data-state={probe?.state ?? 'not-configured'}
      >
        {probe?.message ??
          (busy === 'load'
            ? '正在读取本机配置…'
            : configured
              ? '本机路径已配置，请先检测。'
              : '尚未配置。请在 Studio 设置 → 外部美术工具中选择工具路径。')}
      </output>
      <label>
        人物名称
        <input
          aria-label="人物名称"
          value={spec.name}
          disabled={!!busy || hasActive}
          maxLength={64}
          spellCheck={false}
          onChange={(event) =>
            setSpec((value) => ({ ...value, name: event.target.value }))
          }
          aria-invalid={!validName}
        />
        {!validName && (
          <small className="external-art-error">
            使用小写英文字母、数字、短横线或下划线，并以小写字母开头。
          </small>
        )}
      </label>
      <label>
        <span>移动动作</span>
        <select aria-label="人物移动动作" disabled={!!busy || hasActive}
          value={spec.locomotion ?? ''}
          onChange={event => {
            const selected = event.target.value === 'walk-run/1';
            setSpec(current => {
              const next = { ...current };
              if (selected) next.locomotion = 'walk-run/1';
              else delete next.locomotion;
              return next;
            });
          }}>
          <option value="">仅表情与待机</option>
          <option value="walk-run/1">包含原地步行与跑步</option>
        </select>
      </label>
      {controls.map(({ key, label, ends }) => (
        <label key={key}>
          <span className="external-art-slider-label">
            {label}
            <output>{Math.round(spec[key] * 100)}%</output>
          </span>
          <input
            type="range"
            aria-label={label}
            min={0}
            max={1}
            step={0.01}
            value={spec[key]}
            disabled={!!busy || hasActive}
            onChange={(event) =>
              setSpec((value) => ({
                ...value,
                [key]: event.target.valueAsNumber,
              }))
            }
          />
          <small>{ends}</small>
        </label>
      ))}
      <small>
        形态滑块为相对比例，不代表实际年龄或厘米。附带眼部、表情与待机演示，用于检查导出效果。
      </small>
      <button
        type="button"
        data-action="character-start"
        disabled={
          !!busy ||
          !jobsKnown ||
          hasActive ||
          !!pollError ||
          !validName ||
          probe?.state !== 'ready'
        }
        onClick={() => void start()}
      >
        {busy === 'start'
          ? '正在提交…'
          : hasActive
            ? '当前人物制作中'
            : '制作人物候选'}
      </button>
      {error && (
        <p className="external-art-status external-art-error" role="alert">
          {error}
        </p>
      )}
      {pollError && (
        <div>
          <p className="external-art-status external-art-error" role="alert">
            状态读取失败：{pollError}。制作任务可能仍在后台运行。
          </p>
          <button
            type="button"
            disabled={!!busy}
            onClick={() =>
              void run('refresh', async (current) => {
                const listed = unwrap(
                  await window.aiGameStudio.externalArt.listJobs(projectRoot),
                );
                if (current()) {
                  setJobs(listed);
                  setJobsKnown(true);
                  setPollError('');
                }
              })
            }
          >
            重新读取状态
          </button>
        </div>
      )}
      {jobs.length > 0 && (
        <ul className="external-art-jobs" aria-label="本地人物任务">
          {jobs.slice(0, 5).map((job) => (
            <li key={job.id} data-local-job={job.id}>
              <div className="external-art-job-heading">
                <strong>{job.spec.name}</strong>
                <span>{statuses[job.status]}</span>
              </div>
              <span className="external-art-status" data-state={job.status}>
                {job.message}
              </span>
              {job.error && (
                <small className="external-art-error">
                  {job.error.code}: {job.error.message}
                </small>
              )}
              {active(job) && (
                <button
                  type="button"
                  data-action="character-cancel"
                  disabled={!!busy}
                  onClick={() =>
                    void run('cancel', async (current) => {
                      const updated = unwrap(
                        await window.aiGameStudio.externalArt.cancel({
                          projectRoot,
                          id: job.id,
                        }),
                      );
                      if (current()) replace(updated);
                    })
                  }
                >
                  {busy === 'cancel' ? '正在取消…' : '取消制作'}
                </button>
              )}
              {job.status === 'awaitingReview' &&
                job.assetJobId &&
                job.candidateId && (
                  <button
                    type="button"
                    data-action="character-review"
                    disabled={!!busy}
                    onClick={() =>
                      void run('review', async (current) => {
                        if (current())
                          await onReview(job.assetJobId!, job.candidateId!);
                      })
                    }
                  >
                    审阅人物候选
                  </button>
                )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
