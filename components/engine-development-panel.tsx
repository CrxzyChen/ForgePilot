'use client';

import { useState } from 'react';
import { Check, Copy, FileText, ArrowRight, ChevronRight } from 'lucide-react';
import { Button } from './ui/button';
import {
  enginePlan,
  milestones,
  tasks,
  completedTasks,
  nextTask,
  taskStatusLabel,
  engineDocuments,
  engineStatusText,
} from '../lib/roadmap';

export function EngineDevelopmentPanel() {
  const [selected, setSelected] = useState(milestones[0]!.id);
  const [filter, setFilter] = useState('all');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>(
    'idle',
  );
  const milestone = milestones.find((item) => item.id === selected)!;
  const visible = milestone.tasks.filter(
    (task) =>
      filter === 'all' ||
      (filter === 'done' ? task.status === 'DONE' : task.status !== 'DONE'),
  );
  const done = milestone.tasks.filter((task) => task.status === 'DONE').length;
  async function copyStatus() {
    try {
      await navigator.clipboard.writeText(engineStatusText());
      setCopyState('copied');
    } catch {
      setCopyState('error');
    }
  }
  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div>
            <p className="text-xs text-muted-foreground">
              ForgePilot · ENGINE DEVELOPMENT
            </p>
            <h1 className="mt-1 text-xl font-semibold">{enginePlan.title}</h1>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-sm text-muted-foreground">
              {nextTask
                ? `${nextTask.id} · ${taskStatusLabel(nextTask.status)}`
                : '全部任务已验收'}
            </span>
            <Button variant="outline" onClick={copyStatus}>
              {copyState === 'copied' ? <Check /> : <Copy />}
              {copyState === 'copied' ? '已复制' : '复制状态'}
            </Button>
          </div>
          {copyState === 'error' && (
            <p role="alert" className="w-full text-sm text-destructive">
              复制失败，请检查剪贴板权限后重试。
            </p>
          )}
          <output className="sr-only">
            {copyState === 'copied' ? '状态已复制' : ''}
          </output>
        </div>
      </header>
      <div className="mx-auto max-w-[1480px]">
        <section
          aria-label="建设计划总览"
          className="border-b border-border px-4 py-5 sm:px-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <p className="text-base">{enginePlan.product}</p>
            <p className="shrink-0 text-sm">
              登记验收{' '}
              <strong className="ml-2 font-mono text-xl">
                {completedTasks}/{tasks.length}
              </strong>
            </p>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
            <span>
              {milestones.length} 个里程碑 ·{' '}
              {tasks.reduce((sum, task) => sum + task.acceptance.length, 0)}{' '}
              条验收条件
            </span>
            <span>文档修订：{enginePlan.revisedAt}</span>
            <span>原验收保留其来源范围 · 新框架另行验证</span>
          </div>
          <p className="mt-4 flex items-start gap-2 text-sm">
            <ArrowRight className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              下一项：
              <strong>
                {nextTask?.id} {nextTask?.title}
              </strong>
              。先明确职责、状态与契约，再验证普通运行入口。
            </span>
          </p>
        </section>
        <div className="grid min-w-0 lg:grid-cols-[240px_minmax(0,1fr)]">
          <nav
            aria-label="开发里程碑"
            className="border-b border-border bg-card p-3 lg:border-r lg:border-b-0"
          >
            <p className="px-3 py-2 text-xs text-muted-foreground">
              任务与原验收记录
            </p>
            <div className="grid gap-1 sm:grid-cols-3 lg:grid-cols-1">
              {milestones.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected === item.id}
                  onClick={() => {
                    setSelected(item.id);
                    setFilter('all');
                  }}
                  className={`flex min-h-12 min-w-0 items-center gap-3 rounded-sm border-l-2 px-3 py-2 text-left text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring ${selected === item.id ? 'border-primary bg-accent text-foreground' : 'border-transparent text-muted-foreground'}`}
                >
                  <span className="font-mono text-xs">{item.id}</span>
                  <span className="min-w-0 flex-1">{item.title}</span>
                  <span className="font-mono text-xs">
                    {item.tasks.filter((task) => task.status === 'DONE').length}
                    /{item.tasks.length}
                  </span>
                </button>
              ))}
            </div>
          </nav>
          <section
            aria-label="当前里程碑"
            className="min-w-0 px-4 py-5 sm:px-6"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="text-lg font-semibold">
                <span className="mr-3 font-mono text-primary">
                  {milestone.id}
                </span>
                {milestone.title}
              </h2>
              <p className="text-sm text-muted-foreground">
                {done}/{milestone.tasks.length} 已验收
              </p>
            </div>
            <p className="mt-2 text-sm leading-6">{milestone.outcome}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              前置：{milestone.dependsOn.join('、') || '当前代码基线'} · 能力：
              {milestone.capabilities.join(' / ')}
            </p>
            <fieldset
              aria-label="任务筛选"
              className="my-5 flex flex-wrap gap-2"
            >
              {[
                ['all', '全部任务'],
                ['open', '待完成'],
                ['done', '已验收'],
              ].map(([value, label]) => (
                <Button
                  key={value}
                  variant="outline"
                  aria-pressed={filter === value}
                  className={
                    filter === value
                      ? 'border-primary/40 bg-primary/10 text-primary'
                      : ''
                  }
                  onClick={() => setFilter(value!)}
                >
                  {label}
                </Button>
              ))}
            </fieldset>
            {visible.length === 0 && (
              <output className="block border-t border-border py-10 text-sm text-muted-foreground">
                该里程碑还没有已验收任务。完成实现和验收后，进度会在这里更新。
              </output>
            )}
            <div key={selected + filter}>
              {visible.map((task) => (
                <details
                  key={task.id}
                  className="group border-t border-border py-1"
                >
                  <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-sm py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
                    <span className="font-mono text-xs text-muted-foreground">
                      {task.id}
                    </span>
                    <span className="flex-1 text-sm font-medium">
                      {task.title}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {taskStatusLabel(task.status)}
                    </span>
                  </summary>
                  <div className="space-y-4 pb-5 pl-7 text-sm leading-6">
                    <p>
                      <span className="text-muted-foreground">
                        {milestone.id === enginePlan.reconstruction.newMilestone
                          ? '已有起点：'
                          : '原任务起点：'}
                      </span>
                      {task.startingPoint}
                    </p>
                    <div>
                      <h3 className="font-medium">实现交付物</h3>
                      <ul className="mt-1 list-disc space-y-1 pl-5">
                        {task.deliverables.map((value) => (
                          <li key={value}>{value}</li>
                        ))}
                      </ul>
                    </div>
                    {typeof task.implementation === 'string' && (
                      <div>
                        <h3 className="font-medium">当前记录</h3>
                        <p className="mt-1">{task.implementation}</p>
                      </div>
                    )}
                    {task.implementation && typeof task.implementation !== 'string' && (
                      <div className="space-y-3">
                        <div>
                          <h3 className="font-medium">当前记录</h3>
                          <ul className="mt-1 list-disc space-y-1 pl-5">
                            {task.implementation.completed.length ? (
                              task.implementation.completed.map((value) => (
                                <li key={value}>{value}</li>
                              ))
                            ) : (
                              <li>尚无本项运行实现证据。</li>
                            )}
                          </ul>
                        </div>
                        <div>
                          <h3 className="font-medium">待关闭</h3>
                          <ul className="mt-1 list-disc space-y-1 pl-5">
                            {task.implementation.remaining.map((value) => (
                              <li key={value}>{value}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}
                    <div>
                      <h3 className="font-medium">验收条件</h3>
                      <ul className="mt-2 space-y-3">
                        {task.acceptance.map((item) => (
                          <li key={item.id} className="flex items-start gap-3">
                            <input
                              type="checkbox"
                              checked={item.status === 'PASS'}
                              readOnly
                              disabled
                              aria-label={item.id}
                              className="mt-1.5 size-4 shrink-0 accent-cyan-400"
                            />
                            <span>
                              <span className="mr-2 font-mono text-xs text-muted-foreground">
                                {item.id}
                              </span>
                              {item.criterion}
                              <span className="ml-2 text-xs text-muted-foreground">
                                {item.status === 'PASS' ? '已通过' : '未验证'}
                              </span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {task.evidence.length
                        ? `已关联 ${task.evidence.length} 份证据`
                        : '验收证据尚未登记；勾选由机器计划和验收结果驱动。'}
                    </p>
                    <details>
                      <summary className="cursor-pointer text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {task.entryPointScope
                          ? '规格入口（实施时绑定源码）'
                          : '实现入口'}
                      </summary>
                      <ul className="mt-2 space-y-1 font-mono text-xs text-muted-foreground">
                        {task.entryPoints.map((path) => (
                          <li key={path} className="break-all">
                            {path}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </div>
                </details>
              ))}
            </div>
          </section>
        </div>
        <footer className="grid gap-6 border-t border-border px-4 py-5 text-sm sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section aria-label="开发文档">
            <h2 className="mb-3 font-medium">开发依据</h2>
            <div className="flex flex-wrap gap-x-5 gap-y-3">
              {engineDocuments.map((doc) => (
                <a
                  key={doc.path}
                  className="inline-flex items-center gap-2 rounded-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                  href={`/engine-product/${doc.path}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <FileText className="size-4" />
                  {doc.title}
                </a>
              ))}
            </div>
          </section>
          <section aria-label="外部条件">
            <h2 className="mb-3 font-medium">限定条件</h2>
            <p className="leading-6 text-muted-foreground">
              第二真实音频设备、管理员 GPU 采集暂缓；原生 192 DPI
              环境待具备。仅阻塞对应验证，继续其他开发。高刷新率插值列为独立增强。
            </p>
          </section>
        </footer>
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-6">
          旧推进日志已归档。已有能力保留，新框架实现与完整性能资格分别验收。
          {enginePlan.identity}
        </p>
      </div>
    </main>
  );
}
