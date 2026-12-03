// Actual browser device authorization. The current profile rejects game audio
// until an Audio Server output contract is selected; a running context alone is
// never reported as played or audible PCM.
export class AudioPort {
  #context; #closed=false;
  constructor(){const C=globalThis.AudioContext??globalThis.webkitAudioContext;if(!C)throw Error('WEB_AUDIO_UNAVAILABLE');this.#context=new C();}
  async unlock(event){if(this.#closed)throw Error('WEB_AUDIO_CLOSED');if(!event?.isTrusted)throw Error('WEB_AUDIO_GESTURE_REQUIRED');await this.#context.resume();if(this.#context.state!=='running')throw Error('WEB_AUDIO_UNLOCK_DENIED');return this.observe();}
  async background(){if(!this.#closed&&this.#context.state==='running')await this.#context.suspend();}
  observe(){return {state:this.#context?.state??'closed',sampleRate:this.#context?.sampleRate??null,gamePlayback:'unsupported',closed:this.#closed};}
  async close(){if(this.#closed)return;await this.#context.close();this.#closed=true;this.#context=null;}
}
