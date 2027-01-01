// 模拟对弈：放在一个盖满页面的 iframe 里，引擎代码直接取本页的，不用另外下载
window.fafSimOpen=()=>{
 const code=n=>document.querySelector('script[data-js="'+n+'"]').textContent, S=window.fafSim;
 const worker=URL.createObjectURL(new Blob([['engine','ai','tactics','strategy'].map(code).concat(S.js[0],S.worker).join('\n;\n')],{type:'text/javascript'}));
 const f=document.createElement('iframe');
 f.id='faf-sim';f.title='模拟对弈 / Simulation';
 f.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0;z-index:9999;background:#fff';
 f.srcdoc='<!DOCTYPE html><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+document.querySelector('style').textContent+S.css+'</style><body class="sim">'+S.body
  +'<script>window.fafSimWorker='+JSON.stringify(worker)+'</scr'+'ipt>'
  +['i18n','engine','board','maps','ai','tactics','strategy'].map(code).concat(S.js).map(c=>'<script>'+c.replace(/<\/script/gi,'<\\/script')+'</scr'+'ipt>').join('');
 f.onload=()=>{
  f.contentDocument.getElementById('sim-back').onclick=e=>{
   e.preventDefault();
   const ev=new Event('beforeunload',{cancelable:true});f.contentWindow.dispatchEvent(ev);
   if(ev.defaultPrevented&&!confirm('还在模拟，现在返回会丢掉结果。返回吗？ / Still simulating. Leave and lose the results?'))return;
   f.remove();URL.revokeObjectURL(worker);
  };
 };
 document.body.append(f);
};
