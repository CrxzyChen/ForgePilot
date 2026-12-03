// Semantic mappings and held state belong to Interaction, not the DOM driver.
export class BrowserActions {
  #bindings;#held=new Set();
  constructor(bindings){this.#bindings=new Map(Object.entries(bindings));}
  event({code,pressed}){
    const action=this.#bindings.get(code);if(!action||typeof pressed!=='boolean'||pressed===this.#held.has(code))return [];
    if(pressed)this.#held.add(code);else this.#held.delete(code);
    return [{action,value:pressed}];
  }
  release(){const result=[];for(const code of [...this.#held])result.push(...this.event({code,pressed:false}));return result;}
}
