// Voice notes for WhatsApp. WhatsApp plays voice notes as Ogg files with Opus sound. Firefox records that directly;
// Chrome and Edge record Opus inside WebM, so the Opus packets are moved into an Ogg file here (no re-encoding,
// nothing leaves the browser until it is sent). Safari records MP4 audio, which WhatsApp accepts as an audio file.

/** The best recording format this browser has, and whether it needs moving into Ogg. */
export function recordingFormat():{mime:string;remux:boolean}|null{
 if(typeof MediaRecorder==='undefined')return null;
 for(const [mime,remux] of [['audio/ogg;codecs=opus',false],['audio/webm;codecs=opus',true],['audio/mp4',false]] as const)
  if(MediaRecorder.isTypeSupported(mime))return {mime,remux};
 return null;
}

// ── Reading WebM (EBML) ──
const MASTER=new Set([0x18538067,0x1F43B675,0x1654AE6B,0xAE,0xA0]);// Segment, Cluster, Tracks, TrackEntry, BlockGroup
function vint(b:Uint8Array,at:number,keepMarker:boolean):{value:number;length:number;unknown:boolean}{
 const first=b[at];let length=1,mask=0x80;
 while(length<=8&&!(first&mask)){mask>>=1;length++}
 if(length>8)throw new Error('Not a WebM recording');
 let value=keepMarker?first:first&(mask-1),ones=(first&(mask-1))===mask-1;
 for(let i=1;i<length;i++){value=value*256+b[at+i];if(b[at+i]!==0xff)ones=false}
 return {value,length,unknown:!keepMarker&&ones};
}
/** The Opus set-up header and the sound packets, in order. */
export function opusFromWebm(b:Uint8Array):{head:Uint8Array;packets:Uint8Array[]}{
 let at=0,head:Uint8Array|null=null,track=-1;const packets:Uint8Array[]=[];
 while(at<b.length-2){
  const id=vint(b,at,true);at+=id.length;if(at>=b.length)break;
  const size=vint(b,at,false);at+=size.length;
  if(MASTER.has(id.value))continue;// step inside
  const end=size.unknown?b.length:Math.min(b.length,at+size.value);
  if(id.value===0x63A2&&!head)head=b.slice(at,end);// CodecPrivate = OpusHead
  else if(id.value===0xD7&&track<0){let n=0;for(let i=at;i<end;i++)n=n*256+b[i];track=n}// TrackNumber
  else if(id.value===0xA3||id.value===0xA1){// SimpleBlock, Block
   const t=vint(b,at,false),flags=b[at+t.length+2];
   if((flags&0x06)!==0)throw new Error('This recording cannot be sent as a voice note');
   if(track<0||t.value===track)packets.push(b.slice(at+t.length+3,end));
  }
  at=end;
 }
 if(!head||!packets.length)throw new Error('The recording is empty');
 return {head,packets};
}

// ── Writing Ogg ──
const CRC=(()=>{const t=new Uint32Array(256);for(let i=0;i<256;i++){let r=i<<24;for(let j=0;j<8;j++)r=r&0x80000000?(r<<1)^0x04C11DB7:r<<1;t[i]=r>>>0}return t})();
function crc(b:Uint8Array){let c=0;for(const x of b)c=((c<<8)^CRC[((c>>>24)^x)&0xff])>>>0;return c}
/** Samples (at 48 kHz) in one Opus packet, from its first byte. */
function samples(p:Uint8Array){
 const toc=p[0],config=toc>>3,code=toc&3;
 const ms=config<12?[10,20,40,60][config%4]:config<16?[10,20][config%2]:[2.5,5,10,20][config%4];
 const frames=code===0?1:code<3?2:(p[1]&0x3f);
 return Math.round(frames*ms*48);
}
function page(packets:Uint8Array[],granule:number,serial:number,seq:number,flags:number){
 const lacing:number[]=[];for(const p of packets){let n=p.length;while(n>=255){lacing.push(255);n-=255}lacing.push(n)}
 const body=packets.reduce((n,p)=>n+p.length,0),out=new Uint8Array(27+lacing.length+body),v=new DataView(out.buffer);
 out.set([0x4f,0x67,0x67,0x53,0,flags]);
 v.setUint32(6,granule%0x100000000,true);v.setUint32(10,Math.floor(granule/0x100000000),true);
 v.setUint32(14,serial,true);v.setUint32(18,seq,true);out[26]=lacing.length;out.set(lacing,27);
 let at=27+lacing.length;for(const p of packets){out.set(p,at);at+=p.length}
 v.setUint32(22,crc(out),true);
 return out;
}
/** An Ogg Opus file made from the packets of a WebM recording. */
export function webmToOgg(webm:Uint8Array):Uint8Array{
 const {head,packets}=opusFromWebm(webm),serial=(Math.random()*0xffffffff)>>>0,pages:Uint8Array[]=[];
 const vendor=new TextEncoder().encode('Sai Balaji CRM'),tags=new Uint8Array(8+4+vendor.length+4);
 tags.set(new TextEncoder().encode('OpusTags'));new DataView(tags.buffer).setUint32(8,vendor.length,true);tags.set(vendor,12);
 let seq=0;pages.push(page([head],0,serial,seq++,0x02),page([tags],0,serial,seq++,0));
 let granule=0,group:Uint8Array[]=[],segs=0;
 packets.forEach((p,i)=>{
  const need=Math.floor(p.length/255)+1;
  if(segs+need>255){pages.push(page(group,granule,serial,seq++,0));group=[];segs=0}
  group.push(p);segs+=need;granule+=samples(p);
  if(i===packets.length-1)pages.push(page(group,granule,serial,seq++,0x04));
 });
 const out=new Uint8Array(pages.reduce((n,p)=>n+p.length,0));let at=0;for(const p of pages){out.set(p,at);at+=p.length}
 return out;
}
