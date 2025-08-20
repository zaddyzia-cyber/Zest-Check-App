
const video = document.getElementById('video');
const overlay = document.getElementById('overlay');
const ctx = overlay.getContext('2d');
const dyeSelect = document.getElementById('dye');
const mappingSelect = document.getElementById('mapping');
const rgbEl = document.getElementById('rgb');
const hsvEl = document.getElementById('hsv');
const hueEl = document.getElementById('hue');
const statusEl = document.getElementById('status');
const estimateEl = document.getElementById('estimate');
const saveBtn = document.getElementById('saveBtn');
const exportBtn = document.getElementById('exportBtn');
const resetBtn = document.getElementById('resetBtn');
const samplesTableBody = document.querySelector('#samplesTable tbody');

let samples = JSON.parse(localStorage.getItem('sf_samples')||'[]');

function startCamera(){
  navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}})
    .then(stream=>{video.srcObject=stream; video.play();})
    .catch(err=>{alert('Camera access is required. Error: '+err);});
}

function resizeCanvas(){
  overlay.width = video.videoWidth || 360;
  overlay.height = video.videoHeight || 640;
  drawOverlay();
}

function drawOverlay(){
  if(!overlay.width) return;
  ctx.clearRect(0,0,overlay.width,overlay.height);
  // draw center ROI rectangle
  const w = Math.floor(overlay.width*0.4);
  const h = Math.floor(overlay.height*0.1);
  const x = Math.floor((overlay.width-w)/2);
  const y = Math.floor((overlay.height-h)/2);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 3;
  ctx.strokeRect(x,y,w,h);
  // sampling crosshair
  ctx.beginPath();
  ctx.moveTo(x, y + h/2);
  ctx.lineTo(x+w, y + h/2);
  ctx.moveTo(x + w/2, y);
  ctx.lineTo(x + w/2, y+h);
  ctx.stroke();
}

function getROI(){
  const w = Math.floor(overlay.width*0.4);
  const h = Math.floor(overlay.height*0.1);
  const x = Math.floor((overlay.width-w)/2);
  const y = Math.floor((overlay.height-h)/2);
  return {x,y,w,h};
}

function sampleAverage(){
  const tempCanvas = document.createElement('canvas');
  const tw = overlay.width, th = overlay.height;
  tempCanvas.width = tw; tempCanvas.height = th;
  const tctx = tempCanvas.getContext('2d');
  tctx.drawImage(video, 0,0,tw,th);
  const roi = getROI();
  const img = tctx.getImageData(roi.x, roi.y, roi.w, roi.h);
  let r=0,g=0,b=0,count=0;
  for(let i=0;i<img.data.length;i+=4){
    r += img.data[i];
    g += img.data[i+1];
    b += img.data[i+2];
    count++;
  }
  r = Math.round(r/count); g = Math.round(g/count); b = Math.round(b/count);
  return {r,g,b};
}

function rgbToHsv(r,g,b){
  r/=255; g/=255; b/=255;
  const max = Math.max(r,g,b), min = Math.min(r,g,b);
  let h=0,s=0,v=max;
  const d = max - min;
  s = max === 0 ? 0 : d/max;
  if(max===min){ h=0; } else {
    switch(max){
      case r: h = (g - b)/d + (g < b ? 6 : 0); break;
      case g: h = (b - r)/d + 2; break;
      case b: h = (r - g)/d + 4; break;
    }
    h /= 6;
    h = Math.round(h*360);
  }
  s = Math.round(s*100)/100;
  v = Math.round(v*100)/100;
  return {h,s,v};
}

function determineAnthocyaninStatus(hsv, mapping){
  const h = hsv.h;
  const s = hsv.s;
  const v = hsv.v;
  // colorless detection: very low saturation or very dark/bright -> treat as colorless (very alkaline)
  if(s < 0.12 || v < 0.08){ return {status:'Colorless (very alkaline)', label:'Very Alkaline', fresh:false, estimate:'pH >> 7'}; }
  // red/pink acidic: hue ~330-20 (wrap)
  const inRed = (h >= 340 || h <= 20);
  const inPurple = (h >= 240 && h <= 300);
  const inGreenYellow = (h >= 40 && h <= 140);
  if(inRed) return {status:'Acidic (red/pink) — pH < 7', label:'Acidic', fresh:true, estimate:'pH < 7'};
  if(inPurple) return {status:'Neutral (purple) — pH ≈ 7', label:'Neutral', fresh:false, estimate:'pH ≈ 7'};
  if(inGreenYellow) return {status:'Alkaline (green/yellow) — pH > 7', label:'Alkaline', fresh:false, estimate:'pH > 7'};
  return {status:'Unknown color', label:'Unknown', fresh:false, estimate:'—'};
}

function determineCurcuminStatus(hsv, mapping){
  const h = hsv.h;
  const s = hsv.s;
  const v = hsv.v;
  if(s < 0.12 || v < 0.08){ return {status:'Colorless / very faint', label:'Very Alkaline', fresh:false, estimate:'pH >> 7'}; }
  // curcumin yellow ~40-65 is typical; shifts toward orange/red with alkalinity
  const inYellow = (h >= 40 && h <= 65);
  const inOrange = (h > 15 && h < 40);
  const inRed = (h >= 340 || h <= 15);
  if(inYellow) return {status:'Fresh (yellow) — acidic/neutral', label:'Fresh', fresh:true, estimate:'pH ≤ 7'};
  if(inOrange) return {status:'Slight shift (orange) — moderate alkalinity', label:'Partial', fresh:false, estimate:'pH > 7'};
  if(inRed) return {status:'Strong shift (red) — alkaline', label:'Alkaline', fresh:false, estimate:'pH >> 7'};
  return {status:'Unknown', label:'Unknown', fresh:false, estimate:'—'};
}

function applyMapping(result, mapping){
  if(mapping === 'inverse'){
    // invert fresh/spoiled label for user who has films with inverse behavior
    result.fresh = !result.fresh;
    if(result.fresh) result.status += ' (mapped → Fresh)'; else result.status += ' (mapped → Spoiled)';
  }
  return result;
}

function updateUI(){
  if(video.readyState < 2){ requestAnimationFrame(updateUI); return; }
  resizeCanvas();
  drawOverlay();
  const rgb = sampleAverage();
  const hsv = rgbToHsv(rgb.r,rgb.g,rgb.b);
  rgbEl.textContent = `${rgb.r}, ${rgb.g}, ${rgb.b}`;
  hsvEl.textContent = `${(hsv.h||0)}°, ${Math.round(hsv.s*100)}%, ${Math.round(hsv.v*100)}%`;
  hueEl.textContent = `${hsv.h||0}`;
  const dye = dyeSelect.value;
  const mapping = mappingSelect.value;
  let result = {status:'—', fresh:false, estimate:'—'};
  if(dye === 'anthocyanin'){
    result = determineAnthocyaninStatus(hsv, mapping);
  } else {
    result = determineCurcuminStatus(hsv, mapping);
  }
  result = applyMapping(result, mapping);
  statusEl.textContent = result.status;
  estimateEl.textContent = result.estimate;
  requestAnimationFrame(updateUI);
}

saveBtn.addEventListener('click', ()=>{
  const rgb = sampleAverage();
  const hsv = rgbToHsv(rgb.r,rgb.g,rgb.b);
  const dye = dyeSelect.value;
  const mapping = mappingSelect.value;
  let result = dye === 'anthocyanin' ? determineAnthocyaninStatus(hsv,mapping) : determineCurcuminStatus(hsv,mapping);
  result = applyMapping(result, mapping);
  const entry = {
    time: new Date().toISOString(),
    r: rgb.r, g: rgb.g, b: rgb.b,
    h: hsv.h, s: hsv.s, v: hsv.v,
    dye, mapping, status: result.status, estimate: result.estimate
  };
  samples.push(entry);
  localStorage.setItem('sf_samples', JSON.stringify(samples));
  renderSamples();
});

exportBtn.addEventListener('click', ()=>{
  if(samples.length===0){ alert('No samples to export'); return; }
  const header = ['time','r','g','b','h','s','v','dye','mapping','status','estimate'];
  const rows = samples.map(s=>[s.time,s.r,s.g,s.b,s.h,s.s,s.v,s.dye,s.mapping,`"${s.status}"`,s.estimate].join(','));
  const csv = [header.join(','), ...rows].join('\n');
  const blob = new Blob([csv],{type:'text/csv'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'smart-film-samples.csv'; a.click();
  URL.revokeObjectURL(url);
});

resetBtn.addEventListener('click', ()=>{
  if(confirm('Clear saved samples?')){
    samples = []; localStorage.removeItem('sf_samples'); renderSamples();
  }
});

function renderSamples(){
  samplesTableBody.innerHTML = '';
  samples.forEach((s,i)=>{
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${i+1}</td><td>${new Date(s.time).toLocaleString()}</td><td>${s.r}</td><td>${s.g}</td><td>${s.b}</td><td>${s.h}</td><td>${s.s}</td><td>${s.v}</td><td>${s.dye}</td><td>${s.status}</td>`;
    samplesTableBody.appendChild(tr);
  });
}

window.addEventListener('load', ()=>{
  startCamera();
  video.addEventListener('loadeddata', ()=>{ resizeCanvas(); });
  renderSamples();
  requestAnimationFrame(updateUI);
});
