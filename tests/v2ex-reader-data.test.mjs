import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const dir=process.env.V2EX_DATA_DIR||join(dirname(fileURLToPath(import.meta.url)),'../widgets/v2ex-reader');
const src=readFileSync(join(dir,'widget.bar'),'utf8').split('<![CDATA[')[1].split(']]>')[0].replace('export default {','const component = {');
function provider(){
  const store=new Map(),queue=[],calls=[];
  const context=vm.createContext({$metrix:{storage:{get:k=>store.get(k),set:(k,v)=>store.set(k,v)},invalidate(){}},
    fetch:u=>{calls.push(u); return new Promise(resolve=>queue.push(resolve));}});
  vm.runInContext(src+'\nthis.api={parseFeed,parseTab,parseTopic,save,item,selectFeed,loadFeed,loadTopic,selectTopic,rows,topicKey,notice,view:()=>({feed,chosen,page,cache,errors,pending,limitedUntil}),article,component};',context);
  return {a:context.api,queue,calls,store};
}
const jar=()=>JSON.parse(readFileSync(join(dir,'mock.json'),'utf8'));
const publicTopic=(id,title)=>'<main id="Main"><div class="header"><a href="/member/mock">mock</a><h1>'+title+'</h1></div><div class="topic_content"><p>Example '+id+'</p></div></main>';
const response=(s,html)=>({ok:s===200,status:s,text:async()=>html,json:async()=>JSON.parse(html)});
const turn=()=>new Promise(r=>setImmediate(r));

test('JSON topics normalize optional fields and deduplicate by numeric ID',()=>{
  const {a}=provider(),topics=jar().topics;
  assert.equal(a.parseFeed([topics[0],topics[0],{id:0}]).length,1);
  assert.equal(a.parseFeed([topics[1]])[0].id,'700002');
  assert.equal(a.parseFeed([]).length,0);
  assert.throws(()=>a.parseFeed({message:"unavailable"}),/layout/);
  assert.throws(()=>a.parseFeed([{id:7}]),/layout/);
});
test('dates follow the public source offset, with feed fallback and no fabricated reply timestamp',()=>{
  const {a}=provider();
  const src=publicTopic(1,'测试 readout').replace('<h1>','<span title="2026-12-30 08:17:00 +0800">published</span><h1>')
    .replace('</main>','<div id="r_1"><a href="/member/mock">mock</a><span class="no">1</span><span title="2026-12-30 09:25:00 +0800">replied</span><div class="reply_content">混合内容 Mixed text</div></div></main>');
  const topic=a.parseTopic(src,{at:100,id:'1'},1);
  assert.equal(topic.at,Date.parse("2026-12-30T00:17:00Z")/1000);
  assert.equal(topic.replies[0].at,Date.parse("2026-12-30T01:25:00Z")/1000);
  assert.equal(a.parseTopic(publicTopic(1,'fallback'),{at:100,id:'1'},1).at,100);
  assert.equal(a.parseTopic(src.replaceAll(/title="[^"]+"/g,'title="unknown"'),{at:100,id:'1'},1).replies[0].at,0);
});
test('missing topic or malformed homepage is not saved as an empty feed',()=>{
  const {a}=provider();for(const html of ['<html><title>Unavailable</title></html>','<main id="Main"></main>']){
    assert.throws(()=>a.parseTopic(html,{},1),/layout/);assert.throws(()=>a.parseTab(html),/layout/);
  }
  assert.equal(a.parseTab('<div id="Main"><div id="Tabs"></div></div>').length,0);
});
test('overlapping requests are coalesced; older response cannot replace selected reader',async()=>{
  const {a,queue,calls}=provider();const data=jar().topics;
  a.save('feed:hot',a.parseFeed(data));a.selectTopic('700001',false);a.selectTopic('700001',false);a.selectTopic('700002',false);
  assert.equal(calls.length,2);
  queue[1](response(200,publicTopic(2,'Second')));await turn();
  queue[0](response(200,publicTopic(1,'First')));await turn();
  assert.equal(a.view().chosen.id,'700002');assert.equal(a.item('topic:700002:1').data.title,'Second');
  a.selectTopic('700001',false);assert.equal(calls.length,2);assert.equal(a.item('topic:700001:1').data.title,'First');
});
test('concurrent channel changes keep each result with the correct channel',async()=>{
  const {a,queue,calls}=provider();a.selectFeed('hot');a.selectFeed('latest');assert.equal(calls.length,2);
  queue[1](response(200,JSON.stringify([jar().topics[1]])));await turn();queue[0](response(200,JSON.stringify([jar().topics[0]])));await turn();
  assert.equal(a.view().feed,'latest');assert.equal(a.rows()[0].id,'700002');a.selectFeed('hot');assert.equal(a.rows()[0].id,'700001');
});
test('longer upstream cooldown is honored across channels',async()=>{
  const {a,queue,calls}=provider(),before=Date.now();a.selectFeed('hot');
  queue[0]({ok:false,status:429,headers:{get:()=> '1800'}});await turn();
  assert.ok(a.view().limitedUntil>=before+1800000);a.selectFeed('latest');assert.equal(calls.length,1);
  assert.equal(a.view().errors['feed:latest'],'limited');
});
test('bounded cache does not grow with reading history',()=>{
  const {a,store}=provider();for(let i=0;i<45;i++)a.save('topic:'+i+':1',{title:'示例',body:'页'.repeat(12000),replies:[]});
  const persisted=JSON.parse(store.get('public-reading.v1'));assert.ok(persisted.items.length<24);
  assert.ok(store.get('public-reading.v1').length<=192000);assert.ok(Buffer.byteLength(store.get('public-reading.v1'))<1024*1024);
});

test('public topic and reply media retain source order and nullable real avatars',()=>{
  const {a}=provider(), x=jar().topics[0];
  x.member.avatar_normal="//cdn.v2ex.com/avatar/example.png";
  const t=a.parseFeed([x])[0];
  assert.equal(t.avatar,"https://cdn.v2ex.com/avatar/example.png");
  const raw='<div id="Main"><div class="header"><img class="avatar" src="//cdn.v2ex.com/avatar/author.png"><a href="/member/mock">mock</a><h1>Media</h1></div><div class="topic_content"><p>before</p><img src="https://i.v2ex.co/topic.png"><p>after</p><img src="https://example.invalid/external.png"></div><div id="r_1"><img class="avatar" src="//cdn.v2ex.com/avatar/reply.png"><a href="/member/reply">reply</a><span class="no">1</span><div class="reply_content"><img data-src="//i.imgur.com/reply.png" src="placeholder.png"></div></div></div>';
  const d=a.parseTopic(raw,t,1);
  assert.equal(d.avatar,"https://cdn.v2ex.com/avatar/author.png");
  assert.equal(d.media[0].text,"before");
  assert.equal(d.media[1].src,"https://i.v2ex.co/topic.png");
  assert.equal(d.media[2].text,"after");assert.equal(d.media[3].unavailable,true);
  assert.equal(d.replies[0].avatar,"https://cdn.v2ex.com/avatar/reply.png");
  assert.equal(d.replies[0].media[0].src,"https://i.imgur.com/reply.png");
});

const reference=process.env.X2VE_FIXTURES;
test('upstream invented homepage: all topic IDs, titles, authors and reply counts',{skip:!reference},()=>{
  const {a}=provider(),name='home-tab',expected=JSON.parse(readFileSync(join(reference,name+'.expected.json'),'utf8'));
  const got=a.parseTab(readFileSync(join(reference,name+'.html'),'utf8'));assert.equal(got.length,expected.topics.length);
  for(let i=0;i<got.length;i++){const x=got[i],y=expected.topics[i];assert.equal(x.id,String(y.id));assert.equal(x.title,y.title);assert.equal(x.author,y.author);assert.equal(x.count,y.replies);}
});
for(const name of ['topic-code','topic-supplement','topic-paged'])
test('upstream invented '+name+': title, author, pagination and each reply floor',{skip:!reference},()=>{
  const {a}=provider(),expected=JSON.parse(readFileSync(join(reference,name+'.expected.json'),'utf8'));
  const got=a.parseTopic(readFileSync(join(reference,name+'.html'),'utf8'),{id:String(expected.id),node:'Example'},1);
  assert.equal(got.author,expected.author);assert.equal(got.title,expected.title);assert.equal(got.pages,expected.pageCount);
  assert.equal(got.replies.length,expected.replies.length);assert.ok(got.body.length>10);
  for(let i=0;i<got.replies.length;i++){assert.equal(got.replies[i].floor,expected.replies[i].floor);assert.equal(got.replies[i].author,expected.replies[i].author);}
});
