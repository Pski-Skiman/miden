'use strict';
// 设置只向本机发送新密钥，不将它读回界面或存入浏览器偏好。
window.MidenAI=(()=>{
 function panel(){return `
 <section class="panel">
  <h2>AI API Key</h2>
  <p>创作助手和取名器默认使用 DeepSeek。密钥由当前 Windows 账户加密保存。</p>
  <label for="deepseekKey">DeepSeek API Key</label>
  <div class="toolbar">
   <input type="password" autocomplete="new-password" id="deepseekKey" placeholder="粘贴密钥" spellcheck="false" maxlength="1024">
   <button type="button" id="saveKey" class="primary">保存密钥</button>
   <button type="button" id="clearKey" hidden>清除密钥</button>
  </div>
  <p id="aiStorage" class="subtle"></p>
  <div class="toolbar">
   <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer">在 DeepSeek 创建 API Key</a>
   <a href="https://api-docs.deepseek.com/zh-cn/" target="_blank" rel="noopener noreferrer">DeepSeek API 文档</a>
  </div>
 </section>
 <section class="panel">
  <h2>服务与连接</h2>
  <p id="aiDefaultService"></p>
  <p id="aiLocalStatus" role="status">正在读取本机配置…</p>
  <button type="button" id="testAiConnection">测试 DeepSeek 连接</button>
  <p class="subtle">连接测试仅请求 DeepSeek 的模型列表。</p>
  <p id="aiConnectionResult" role="status"></p>
 </section>`;}
function bind(){
 // 渲染设置只读取本机状态。点测试按钮后才向本机服务发起连接测试请求。
 const config=$('#aiLocalStatus'),service=$('#aiDefaultService'),button=$('#testAiConnection'),result=$('#aiConnectionResult');
 const input=$('#deepseekKey'),save=$('#saveKey'),clear=$('#clearKey'),storage=$('#aiStorage');
 async function update(action){
  if(action==='save'&&!input.value.trim())return toast('请先粘贴密钥');
  if(action==='clear'&&!confirm('清除当前保存的 DeepSeek 密钥？旧文件不会被改动。'))return;
  save.disabled=clear.disabled=button.disabled=true;
  try{
   await api('/api/ai/key',action==='save'?{action,key:input.value.trim()}:{action});
   input.value='';
   result.textContent=action==='save'?'密钥已加密保存。':'密钥已清除。';
   await refresh();
  }catch(e){result.textContent=e.message;}
  finally{save.disabled=clear.disabled=button.disabled=false;}
 }
 save.onclick=()=>update('save');
 clear.onclick=()=>update('clear');
 async function refresh(){
  try{
   const status=await api('/api/ai/status');
   const namegen=status.namegen;
   clear.hidden=status.credential!=='protected';
   const state=status.credential==='protected'?'已加密保存。':status.credential==='inactive'?'未启用密钥，请在当前账户重新保存。':'';
   storage.textContent=state+(status.legacyFile?'检测到旧配置。加密保存不会删除旧文件中的明文密钥，请自行检查。':'');
   service.textContent=`默认服务：${namegen.provider} · ${namegen.model} · ${namegen.baseUrl}`;
   const assistant=status.enabled?[status.provider,status.model,status.host,status.hasKey?'已检测到密钥':'待配置密钥'].filter(Boolean).join(' · '):'已关闭';
   config.textContent=`创作助手：${assistant}。取名器：${namegen.available?'已检测到密钥':'待配置密钥'}。`;
  }catch(error){config.textContent='读取 AI 配置失败：'+error.message;}
 }
 button.onclick=async()=>{
  button.disabled=true;
  result.textContent='正在测试…';
  try{
   const status=await api('/api/namegen/ai/ping',{});
   result.textContent=status.ok?`连接正常 · ${status.elapsedMs}ms`:'连接失败：'+status.error;
  }catch(error){result.textContent='连接测试失败：'+error.message;}
  finally{button.disabled=false;await refresh();}
 };
 void refresh();
}

 // 按完整行解析，避免网络分块截断汉字。只有收到最终结果才允许另存为资料。
 async function suggest(payload,dialog,output){
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  dialog.addEventListener('close',cancel,{once:true});
  output.innerHTML='<p role="status">正在等待回复…</p><pre></pre>';
  const state=output.querySelector('p'),preview=output.querySelector('pre');
  try{
   const response=await fetch('/api/ai',{method:'POST',signal:controller.signal,
    headers:{'Content-Type':'application/json','X-Workspace-Token':S.token},
    body:JSON.stringify({...payload,stream:true})});
   if(!response.ok)throw Error((await response.json()).error||'本地服务请求失败');
   const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
   let rest='';
   while(true){
    const {value,done}=await reader.read();
    if(done)throw Error('回复中断，请重试');
    const rows=(rest+value).split('\n');
    rest=rows.pop();
    for(const line of rows){
     if(!line)continue;
     const row=JSON.parse(line);
     if(row.result){
      if(row.result.error)throw Error(row.result.error);
      if(!row.result.text)throw Error('服务没有返回建议');
      return row.result;
     }
     if(row.delta){
      state.textContent='正在生成建议…';
      preview.append(document.createTextNode(row.delta));
     }
    }
   }
  }catch(error){
   if(error.name!=='AbortError')state.textContent=error.message;
   return null;
  }finally{dialog.removeEventListener('close',cancel);}
 }
 return {panel,bind,suggest};
})();
