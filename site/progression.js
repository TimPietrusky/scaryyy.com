// Keys match the dry and room takes in the voice pack. Captions are
// available even before the audio module arrives or with sound off.
export const replies = {
  jo_night: 'One night a month. That’s all I get.',
  jo_cut: 'Hey! Cut it out!',
  jo_off: 'Seriously? On my one night off?',
  jo_who: 'Who said that?',
  jo_hell: 'What the hell is going on?',
  jo_tv: 'What the hell was that?!',
  jo_channel: 'Get out of my TV!',
  jo_challenge: 'Show yourself! Come on!',
  jo_out: 'Get out of my house!',
  jo_away: 'Why won’t you go away?!',
};
// One attempt. Points come from completed events, never from key repeats,
// the render loop, Jo's own switches or his incidental startle animations.
export const basics = ['lamp','radio'];
export class Haunting {
  constructor() { this.reset(); }
  reset() {
    this.used = new Set();
    this.landed = new Set();
    this.tv = this.lines = this.hits = this.scares = 0;
    this.listening = this.fighting = this.fleeing = false;
  }
  get fear() {
    // TV shocks advance fear early. The optional boost tapers across
    // the confrontation, so neither route reaches 100 before he breaks.
    // Giving up is itself the final scare. Keep the actual event counts.
    if(this.fleeing)return 100;
    const events=this.hits+this.scares;
    const shock=[0,10,15][this.tv];
    return this.used.size*5 + (this.used.size===basics.length?5:0) + this.landed.size*15 + this.lines*10 +
      events*7 + shock*(5-events)/5;
  }
  get broken() { return this.hits === 3 && this.scares === 2; }
  lock(key) {
    if (basics.includes(key)) return '';
    if (this.used.size < basics.length) return this.next();
    if (key === 'books' || key === 'frame') return '';
    if (key === 'throw') return this.fleeing ? 'Confrontation over' : '';
    if (this.landed.size < 2) return this.next();
    if (key === 'tv') return '';
    if (key === 'voice') return this.listening ? 'Listen…' : '';
    if (this.lines < 2) return this.next();
    return '';
  }
  next() {
    if(this.fleeing)return 'Heading outside';
    const left = basics.filter(k=>!this.used.has(k));
    if (left.length) return left.length===basics.length ? 'Try lamp + radio' : 'Try '+left[0];
    if (!this.landed.size) return 'Drop book + frame';
    if (this.landed.size < 2) return this.landed.has('books') ? 'Drop the frame' : 'Drop a book';
    if (this.lines < 2) return this.listening ? 'Listening…' : this.lines ? 'Whisper again' : 'Whisper twice';
    if (!this.fighting) return 'Ghost or Scare';
    if (this.broken) return 'Terrified';
    if (this.hits === 3) return 'Scare '+this.scares+'/2';
    if (this.scares === 2) return 'Throw '+this.hits+'/3';
    return 'Hit '+this.hits+'/3 · Scare '+this.scares+'/2';
  }
  mood() {
    const level = this.fear/100;
    const word = this.fleeing ? 'terrified' : this.broken ? 'scared' :
      this.fighting ? (this.hits>=2?'hurt':'furious') :
      this.tv ? 'shaken' : this.lines ? 'angry' : this.landed.size ? 'furious' : level ? 'annoyed' : 'calm';
    return {level,word,mood:level>=.8?'scared':level?'uneasy':'calm'};
  }
}
