const language=window.CATALOG_LANGUAGE||"zh";
const en=language==="en";
const labels=en?{bar:"Menu bar",js:"Dashboard",finance:"Finance",system:"System",network:"Network",life:"Life",dev:"Developer",other:"Other",loading:"Browse all community widgets",empty:"No matching widgets",source:"Source",search:"Search by name, description or author"}:{bar:"菜单栏",js:"桌面卡片",finance:"金融",system:"系统",network:"网络",life:"生活",dev:"开发",other:"其他",loading:"全部社区组件",empty:"没有匹配的组件",source:"查看源码",search:"搜索名称、简介或作者"};
const catalog=JSON.parse(document.querySelector("#catalog-data").textContent);
const search=document.querySelector("#search");
const grid=document.querySelector("#grid");
const status=document.querySelector("#results");
const empty=document.querySelector("#empty");
const state={query:"",kind:"all",category:"all"};
const h=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const tint={finance:"#65503c",system:"#335169",network:"#385988",life:"#3c6c5c",dev:"#4f4d77",other:"#625872"};
function render(){
  const terms=state.query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const items=catalog.filter(item=>(state.kind==="all"||item.kind===state.kind)&&(state.category==="all"||item.category===state.category)&&terms.every(term=>`${item.name} ${item.description} ${item.author} ${item.id}`.toLocaleLowerCase().includes(term)));
  status.textContent=`${items.length} / ${catalog.length} ${labels.loading}`;
  empty.hidden=items.length>0;
  grid.innerHTML=items.map(item=>{
    const name=h(item.name),description=h(item.description),category=h(labels[item.category]||labels.other);
    const cover=item.preview?`<img loading="lazy" src="${h(item.href)}${encodeURIComponent(item.preview)}" alt="${name} preview">`:`<div class="thumb-placeholder" aria-hidden="true">${h(item.name.slice(0,1))}</div>`;
    return `<article class="widget"><a class="thumb" href="${h(item.href)}" style="--tint:${tint[item.category]||tint.other}"><span class="kind">${item.kind==="bar"?labels.bar:labels.js}</span>${cover}</a><div class="widget-body"><div class="widget-top"><h2 title="${name}">${name}</h2><span class="category">${category}</span></div><p class="description">${description}</p><div class="widget-footer"><span>${h(item.author)} · v${h(item.version)}</span><div class="actions"><a href="${h(item.href)}">${en?"Preview":"预览"} →</a><a href="https://github.com/mcxen/ScriptBoard-Market/tree/main/widgets/${encodeURIComponent(item.id)}">${labels.source}</a></div></div></div></article>`
  }).join("");
}
search.addEventListener("input",()=>{state.query=search.value;render()});
document.querySelectorAll("[data-kind]").forEach(button=>button.addEventListener("click",()=>{state.kind=button.dataset.kind;document.querySelectorAll("[data-kind]").forEach(other=>{const active=other===button;other.classList.toggle("active",active);other.setAttribute("aria-pressed",String(active))});render()}));
document.querySelectorAll("[data-category]").forEach(button=>button.addEventListener("click",()=>{state.category=button.dataset.category;document.querySelectorAll("[data-category]").forEach(other=>{const active=other===button;other.classList.toggle("active",active);other.setAttribute("aria-pressed",String(active))});render()}));
document.addEventListener("keydown",event=>{if(event.key==="/"&&document.activeElement!==search){event.preventDefault();search.focus()}if(event.key==="Escape"&&document.activeElement===search){search.value="";state.query="";render();search.blur()}});
render();
