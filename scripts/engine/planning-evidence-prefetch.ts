import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import type {FunctionalPlan} from '../../lib/engine-development.ts';

/** Preparation only: malformed data still fails at its original validate assertion. */
export function planningEvidencePaths(plan:FunctionalPlan,pendingTasks:readonly string[]):string[] {
  const paths:string[]=[];
  if(!Array.isArray(plan?.rounds))return paths;
  for(const round of plan.rounds){
    if(!Array.isArray(round?.tasks))continue;
    for(const task of round.tasks){
      if(task?.status!=='PASSED'||!Array.isArray(task.evidence))continue;
      for(const evidencePath of task.evidence){
        if(typeof evidencePath!=='string')continue;
        try {
          const report=JSON.parse(readFileSync(evidencePath,'utf8'));
          if(report?.artifactHashes&&typeof report.artifactHashes==='object')
            paths.push(...Object.keys(report.artifactHashes));
          if(!pendingTasks.includes(task.id)&&report?.hashes&&typeof report.hashes==='object'){
            for(const path of Object.keys(report.hashes)){
              if(task.kind!=='baseline')paths.push(path);
              else if(typeof report.sourceSnapshots?.[path]==='string')
                paths.push(resolve(dirname(evidencePath),report.sourceSnapshots[path]));
            }
          }
        } catch {
          // Original receipt read/parse and field assertions own the failure.
        }
      }
    }
  }
  return paths;
}
