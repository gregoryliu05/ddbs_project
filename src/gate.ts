/** Fair in-process read/write gate. A queued writer prevents new readers starving it. */
export class Gate {
  private readers = 0;
  private writer = false;
  private queue: { write: boolean; start: () => void }[] = [];
  private drain() {
    if (this.writer || !this.queue.length) return;
    if (this.queue[0].write) { if (!this.readers) this.queue.shift()!.start(); }
    else while (this.queue.length && !this.queue[0].write) this.queue.shift()!.start();
  }
  private run<T>(write: boolean, fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve,reject)=>{
      this.queue.push({write,start:()=>{
        if (write) this.writer = true; else this.readers++;
        fn().then(resolve,reject).finally(()=>{if(write)this.writer=false;else this.readers--;this.drain();});
      }});
      this.drain();
    });
  }
  read<T>(fn:()=>Promise<T>) { return this.run(false,fn); }
  write<T>(fn:()=>Promise<T>) { return this.run(true,fn); }
}
