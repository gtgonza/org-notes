import { listBackups, type Job } from './backups';

export async function runBackup(job: Job) {
  if (job.kind === 'Automático') {
    const latest = (await listBackups()).find(k=>k[2] === job.kind);
    if (latest && Date.now()-latest[1] < job.policy.hours*3600000) return;
  }
  const worker = new Worker(new URL('./backup.worker.ts',import.meta.url),{type:'module'});
  try {
    await new Promise<void>((resolve,reject) => {
      worker.onmessage = ({data}) => data.error ? reject(new Error(data.error)) : resolve();
      worker.onerror = () => reject(new Error('No se pudo ejecutar el respaldo.'));
      worker.postMessage(job);
    });
  } finally { worker.terminate(); }
}
