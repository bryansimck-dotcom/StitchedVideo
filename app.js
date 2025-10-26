const segmentCount = 3;
let stream, recorder, chunks = [], segmentBlobs = [];
let currentSegment = 0;

const preview = document.getElementById('preview');
const recordBtn = document.getElementById('recordBtn');
const stopBtn = document.getElementById('stopBtn');
const segmentStatus = document.getElementById('segmentStatus');
const segmentsContainer = document.getElementById('segmentsContainer');
const concatBtn = document.getElementById('concatBtn');
const concatStatus = document.getElementById('concatStatus');
const mergedOutput = document.getElementById('mergedOutput');

async function initCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    preview.srcObject = stream;
    recordBtn.disabled = false;
    segmentStatus.textContent = "Ready to record segment 1";
  } catch (err) {
    segmentStatus.textContent = "Camera access denied or unavailable.";
    console.error(err);
  }
}
initCamera();

recordBtn.addEventListener('click', () => {
  chunks = [];
  recorder = new MediaRecorder(stream, { mimeType: 'video/webm; codecs=vp8,opus' });

  recorder.ondataavailable = e => e.data.size > 0 && chunks.push(e.data);
  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: 'video/webm' });
    segmentBlobs.push(blob);
    displaySegment(blob, currentSegment + 1);
    currentSegment++;

    if (currentSegment < segmentCount) {
      recordBtn.disabled = false;
      segmentStatus.textContent = `Ready to record segment ${currentSegment + 1}`;
    } else {
      recordBtn.disabled = true;
      stopBtn.disabled = true;
      stream.getTracks().forEach(t => t.stop());
      segmentStatus.textContent = "Recording done!";
      concatBtn.style.display = "";
    }
  };

  recorder.start();
  recordBtn.disabled = true;
  stopBtn.disabled = false;
  segmentStatus.textContent = `Recording segment ${currentSegment + 1}...`;
});

stopBtn.addEventListener('click', () => {
  if (recorder && recorder.state === "recording") recorder.stop();
  stopBtn.disabled = true;
});

function displaySegment(blob, num) {
  const url = URL.createObjectURL(blob);
  const div = document.createElement('div');
  div.innerHTML = `
    <b>Segment ${num}:</b><br>
    <video src="${url}" controls width="320"></video><br>
    <a href="${url}" download="segment${num}.webm">Download Segment</a><br><br>`;
  segmentsContainer.appendChild(div);
}

// FFmpeg setup
let ffmpeg;
async function loadFFmpeg() {
  if (!ffmpeg) {
    const { FFmpeg } = FFmpegWASM;
    ffmpeg = new FFmpeg({ log: true });
    await ffmpeg.load({
      workerLoadURL: '/ffmpeg/ffmpeg-worker.js',
      coreURL: '/ffmpeg/ffmpeg-core.js',
      wasmURL: '/ffmpeg/ffmpeg-core.wasm'
    });
  }
}

concatBtn.addEventListener('click', async () => {
  concatStatus.textContent = 'Loading FFmpeg... please wait.';
  await loadFFmpeg();

  // Cleanup previous files
  const safeDelete = async f => { try { await ffmpeg.deleteFile(f); } catch {} };
  await Promise.all([
    safeDelete('concat.txt'),
    ...Array.from({ length: segmentCount }, (_, i) => safeDelete(`s${i + 1}.webm`)),
    safeDelete('output.webm')
  ]);

  // Write all segments
  for (let i = 0; i < segmentCount; ++i) {
    const data = new Uint8Array(await segmentBlobs[i].arrayBuffer());
    await ffmpeg.writeFile(`s${i + 1}.webm`, data);
  }

  const concatList = Array(segmentCount)
    .fill(0)
    .map((_, i) => `file s${i + 1}.webm`)
    .join("\n");

  await ffmpeg.writeFile('concat.txt', concatList);
  concatStatus.textContent = 'Stitching with ffmpeg... please wait.';

  await ffmpeg.exec(['-f', 'concat', '-safe', '0', '-i', 'concat.txt', '-c', 'copy', 'output.webm']);
  const output = await ffmpeg.readFile('output.webm');
  const outBlob = new Blob([output.buffer], { type: 'video/webm' });
  const outUrl = URL.createObjectURL(outBlob);

  mergedOutput.innerHTML = `
    <h3>Merged Video</h3>
    <video src="${outUrl}" controls width="320"></video><br>
    <a href="${outUrl}" download="merged.webm">Download Merged WebM</a>`;
  concatStatus.textContent = 'Stitching complete!';
});