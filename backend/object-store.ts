// Minimal S3-compatible client for Cloudflare R2 (AWS Signature Version 4),
// so uploads and backups need no extra SDK.
import {createHash,createHmac} from 'node:crypto';

export type Bucket={endpoint:string;bucket:string;accessKeyId:string;secretAccessKey:string;region:string};

/** R2_ACCOUNT_ID (or R2_ENDPOINT), R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and a bucket variable. */
export function bucketFromEnv(bucketVar:'R2_BUCKET'|'R2_BACKUP_BUCKET',env=process.env):Bucket|null{
  const endpoint=env.R2_ENDPOINT||(env.R2_ACCOUNT_ID?`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`:'');
  const bucket=env[bucketVar],accessKeyId=env.R2_ACCESS_KEY_ID,secretAccessKey=env.R2_SECRET_ACCESS_KEY;
  if(!endpoint||!bucket||!accessKeyId||!secretAccessKey)return null;
  return {endpoint:endpoint.replace(/\/$/,''),bucket,accessKeyId,secretAccessKey,region:env.R2_REGION||'auto'};
}

const sha256=(data:string|Uint8Array)=>createHash('sha256').update(data).digest('hex');
const hmac=(key:string|Buffer,data:string)=>createHmac('sha256',key).update(data).digest();
const encodeKey=(key:string)=>key.split('/').map(part=>encodeURIComponent(part).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())).join('/');

export async function objectRequest(b:Bucket,method:'GET'|'PUT'|'DELETE'|'HEAD',key:string,body?:Uint8Array,contentType?:string){
  const url=new URL(`${b.endpoint}/${b.bucket}/${encodeKey(key)}`);
  const stamp=new Date().toISOString().replace(/[-:]|\.\d{3}/g,''),day=stamp.slice(0,8);
  const payload=sha256(body||'');
  const headers:Record<string,string>={host:url.host,'x-amz-content-sha256':payload,'x-amz-date':stamp};
  if(contentType)headers['content-type']=contentType;
  const names=Object.keys(headers).sort();
  const canonical=[method,url.pathname,'',names.map(n=>`${n}:${headers[n].trim()}\n`).join(''),names.join(';'),payload].join('\n');
  const scope=`${day}/${b.region}/s3/aws4_request`;
  const toSign=['AWS4-HMAC-SHA256',stamp,scope,sha256(canonical)].join('\n');
  const signingKey=hmac(hmac(hmac(hmac('AWS4'+b.secretAccessKey,day),b.region),'s3'),'aws4_request');
  const signature=createHmac('sha256',signingKey).update(toSign).digest('hex');
  const {host,...sent}=headers;
  const res=await fetch(url,{method,body:body as BodyInit|undefined,headers:{...sent,authorization:`AWS4-HMAC-SHA256 Credential=${b.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`}});
  if(!res.ok&&!(method==='DELETE'&&res.status===404))throw new Error(`Storage ${method} failed (${res.status})`);
  return res;
}
export const putObject=(b:Bucket,key:string,body:Uint8Array,type='application/octet-stream')=>objectRequest(b,'PUT',key,body,type);
export async function getObject(b:Bucket,key:string){return Buffer.from(await (await objectRequest(b,'GET',key)).arrayBuffer())}
export const deleteObject=(b:Bucket,key:string)=>objectRequest(b,'DELETE',key);
