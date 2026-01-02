document.addEventListener('DOMContentLoaded', () => {
    // 1. DOM Elements Check
    const elements = {
        dropZone: document.getElementById('drop-zone'),
        fileInput: document.getElementById('file-input'),
        fileListContainer: document.getElementById('file-list-container'),
        convertBtn: document.getElementById('convert-btn'),
        heroSection: document.getElementById('hero'),
    };

    // Null check
    for (const [key, el] of Object.entries(elements)) {
        if (!el) {
            console.error(`Critical Error: Element #${key} not found.`);
            return;
        }
    }

    // 2. State Management
    const state = {
        files: [], 
        convertedBlobs: [], 
        totalSize: 0,
        isProcessing: false,
        activeWorkers: 0
    };

    const CONSTANTS = {
        MAX_FILE_SIZE: 10 * 1024 * 1024, // 10MB
        MAX_TOTAL_SIZE: 50 * 1024 * 1024, // 50MB
        COLOR_LIMIT: 256, // [핵심] PNG 색상 수 제한 (256색 = TinyPNG 수준)
        MAX_CONCURRENT: 2 // UPNG가 CPU를 많이 쓰므로 동시 처리 수 줄임
    };

    // 3. Observer & Events
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) entry.target.classList.add('is-visible');
        });
    }, { threshold: 0.1 });

    document.querySelectorAll('.fade-in-section').forEach(section => observer.observe(section));

    elements.dropZone.addEventListener('click', () => elements.fileInput.click());
    
    elements.dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        elements.dropZone.classList.add('border-brand-5', 'bg-white/80');
    });

    elements.dropZone.addEventListener('dragleave', (e) => {
        e.preventDefault();
        elements.dropZone.classList.remove('border-brand-5', 'bg-white/80');
    });

    elements.dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        elements.dropZone.classList.remove('border-brand-5', 'bg-white/80');
        if (e.dataTransfer.files) handleFiles(e.dataTransfer.files);
    });

    elements.fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length > 0) handleFiles(e.target.files);
        elements.fileInput.value = '';
    });

    elements.convertBtn.addEventListener('click', startConversion);

    // 4. Logic Functions

    function resetQueue() {
        state.files = [];
        state.convertedBlobs = [];
        state.totalSize = 0;
        state.isProcessing = false;
        state.activeWorkers = 0;
        
        elements.fileListContainer.innerHTML = '';
        elements.fileListContainer.classList.add('hidden');
        elements.convertBtn.classList.add('hidden');
        elements.convertBtn.innerText = "변환 및 다운로드 시작";
        elements.convertBtn.disabled = false;
    }

    function handleFiles(fileList) {
        resetQueue();

        const newFiles = Array.from(fileList);
        let currentTotalSize = 0;

        newFiles.forEach(file => {
            if (!file.type.match(/image\/(jpeg|png|jpg|webp)/)) return;
            
            if (file.size > CONSTANTS.MAX_FILE_SIZE) {
                alert(`파일 '${file.name}'이(가) 10MB를 초과하여 제외되었습니다.`);
                return;
            }

            if (currentTotalSize + file.size > CONSTANTS.MAX_TOTAL_SIZE) {
                alert('총 용량이 50MB를 초과합니다. 일부 파일은 제외되었습니다.');
                return;
            }

            currentTotalSize += file.size;
            addFileToQueue(file);
        });

        state.totalSize = currentTotalSize;
        updateUI();
    }

    function addFileToQueue(file) {
        const id = Date.now() + Math.random().toString(36).substr(2, 9);
        const fileObj = { id, file, status: 'pending' };
        state.files.push(fileObj);
        renderFileItem(fileObj);
    }

    function renderFileItem(fileObj) {
        const div = document.createElement('div');
        div.id = `file-${fileObj.id}`;
        div.className = "bg-white p-4 rounded-lg shadow-sm flex flex-col md:flex-row items-center gap-4 fade-in-section is-visible";
        
        div.innerHTML = `
            <div class="flex-1 w-full overflow-hidden">
                <p class="font-bold text-brand-5 truncate">${fileObj.file.name}</p>
                <p class="text-xs text-brand-4 file-size-info">${formatBytes(fileObj.file.size)}</p>
            </div>
            <div class="w-full md:w-1/2 flex flex-col gap-1">
                <div class="flex justify-between text-xs font-bold text-brand-3">
                    <span class="status-text">대기 중</span>
                    <span class="progress-text">0%</span>
                </div>
                <progress value="0" max="100" class="w-full h-2"></progress>
            </div>
        `;
        elements.fileListContainer.appendChild(div);
    }

    function updateUI() {
        if (state.files.length > 0) {
            elements.fileListContainer.classList.remove('hidden');
            elements.convertBtn.classList.remove('hidden');
        }
    }

    async function startConversion() {
        if (state.isProcessing) return;
        
        state.isProcessing = true;
        elements.convertBtn.disabled = true;
        elements.convertBtn.innerText = "변환 중...";

        processQueue();
    }

    function processQueue() {
        const pending = state.files.filter(f => f.status === 'pending');
        const processing = state.files.filter(f => f.status === 'processing');

        if (pending.length === 0 && processing.length === 0) {
            state.isProcessing = false;
            elements.convertBtn.innerText = "압축 생성 중...";
            
            setTimeout(async () => {
                try {
                    await createAndDownloadZip();
                    elements.convertBtn.innerText = "변환 완료";
                    elements.convertBtn.disabled = false;
                } catch (e) {
                    console.error(e);
                    alert("압축 생성 중 오류가 발생했습니다.");
                    elements.convertBtn.innerText = "오류 발생";
                }
            }, 500); 
            return;
        }

        while (state.activeWorkers < CONSTANTS.MAX_CONCURRENT && pending.length > 0) {
            const nextFile = pending[0];
            nextFile.status = 'processing'; 
            processFile(nextFile);
            pending.shift(); 
        }
    }

    // [핵심] UPNG.js를 이용한 고화질 PNG 압축 로직
    async function processFile(fileObj) {
        state.activeWorkers++;
        updateFileStatus(fileObj.id, '이미지 로딩...', 10);

        try {
            const imgBitmap = await loadImage(fileObj.file);
            updateFileStatus(fileObj.id, '데이터 분석...', 30);

            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            
            // [중요] 원본 해상도(크기) 100% 유지
            const width = imgBitmap.width;
            const height = imgBitmap.height;

            canvas.width = width;
            canvas.height = height;
            
            // 이미지 그리기
            ctx.drawImage(imgBitmap, 0, 0);

            // 픽셀 데이터 추출
            updateFileStatus(fileObj.id, '색상 최적화...', 50);
            
            // UI 업데이트를 위해 잠시 지연 (UPNG가 무겁기 때문)
            setTimeout(() => {
                try {
                    // Canvas에서 RGBA 데이터 가져오기
                    const imageData = ctx.getImageData(0, 0, width, height).data;
                    
                    // [핵심] UPNG 인코딩 (압축 수행)
                    // buffer, width, height, colors(256)
                    // 이 과정이 파일 용량을 대폭 줄여줍니다.
                    const compressed = UPNG.encode([imageData.buffer], width, height, CONSTANTS.COLOR_LIMIT);
                    
                    const blob = new Blob([compressed], { type: "image/png" });

                    if (!blob) throw new Error('Compression failed');

                    const originalName = fileObj.file.name.replace(/\.[^/.]+$/, "");
                    state.convertedBlobs.push({
                        name: `min_${originalName}.png`, // 무조건 .png로 저장
                        blob: blob
                    });

                    // 용량 감소 결과 표시
                    const sizeEl = document.querySelector(`#file-${fileObj.id} .file-size-info`);
                    if (sizeEl) {
                        const originalStr = formatBytes(fileObj.file.size);
                        const newStr = formatBytes(blob.size);
                        // 용량이 줄었는지 늘었는지(드물게)에 따라 색상 표시
                        const colorClass = blob.size < fileObj.file.size ? "text-brand-5" : "text-brand-3";
                        sizeEl.innerHTML = `${originalStr} <span class="${colorClass} font-bold">→ ${newStr}</span>`;
                    }

                    fileObj.status = 'done';
                    updateFileStatus(fileObj.id, '완료', 100);
                    
                    state.activeWorkers--;
                    processQueue();

                } catch (innerError) {
                    console.error("Compression Error:", innerError);
                    fileObj.status = 'error';
                    updateFileStatus(fileObj.id, '압축 실패', 0);
                    state.activeWorkers--;
                    processQueue();
                }
            }, 100); // 100ms 딜레이로 UI 렌더링 확보

        } catch (error) {
            console.error(error);
            fileObj.status = 'error';
            updateFileStatus(fileObj.id, '에러 발생', 0);
            state.activeWorkers--;
            processQueue();
        }
    }

    function loadImage(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                resolve(img);
            };
            img.onerror = reject;
            img.src = url;
        });
    }

    function updateFileStatus(id, text, percent) {
        const el = document.getElementById(`file-${id}`);
        if (!el) return;
        const statusText = el.querySelector('.status-text');
        const progressText = el.querySelector('.progress-text');
        const progressBar = el.querySelector('progress');
        
        if (statusText) statusText.innerText = text;
        if (progressText) progressText.innerText = `${percent}%`;
        if (progressBar) progressBar.value = percent;
    }

    function formatBytes(bytes, decimals = 2) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
    }

    async function createAndDownloadZip() {
        if (state.convertedBlobs.length === 0) {
            alert("변환된 파일이 없습니다.");
            return;
        }

        const zip = new SimpleZip();
        for (const item of state.convertedBlobs) {
            await zip.addFile(item.name, item.blob);
        }

        const zipBlob = await zip.generate();
        const url = URL.createObjectURL(zipBlob);
        
        const a = document.createElement('a');
        a.href = url;
        a.download = `doyose_optimized_${Date.now()}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
});

// ZIP 파일 생성 클래스 (기존 로직 유지)
class SimpleZip {
    constructor() {
        this.files = [];
    }

    async addFile(name, blob) {
        const data = new Uint8Array(await blob.arrayBuffer());
        this.files.push({ name, data });
    }

    async generate() {
        const parts = [];
        let offset = 0;
        const centralDirectory = [];

        for (const file of this.files) {
            const nameBytes = new TextEncoder().encode(file.name);
            const crc = this.crc32(file.data);
            const size = file.data.length;

            const header = new Uint8Array(30 + nameBytes.length);
            const view = new DataView(header.buffer);

            view.setUint32(0, 0x04034b50, true); 
            view.setUint16(4, 10, true); 
            view.setUint16(6, 0, true); 
            view.setUint16(8, 0, true); 
            view.setUint16(10, 0, true); 
            view.setUint16(12, 0, true); 
            view.setUint32(14, crc, true); 
            view.setUint32(18, size, true); 
            view.setUint32(22, size, true); 
            view.setUint16(26, nameBytes.length, true); 
            view.setUint16(28, 0, true); 

            header.set(nameBytes, 30);
            parts.push(header);
            parts.push(file.data);

            const cdr = new Uint8Array(46 + nameBytes.length);
            const cdrView = new DataView(cdr.buffer);

            cdrView.setUint32(0, 0x02014b50, true); 
            cdrView.setUint16(4, 10, true); 
            cdrView.setUint16(6, 10, true); 
            cdrView.setUint16(8, 0, true); 
            cdrView.setUint16(10, 0, true); 
            cdrView.setUint16(12, 0, true); 
            cdrView.setUint16(14, 0, true); 
            cdrView.setUint32(16, crc, true); 
            cdrView.setUint32(20, size, true); 
            cdrView.setUint32(24, size, true); 
            cdrView.setUint16(28, nameBytes.length, true); 
            cdrView.setUint16(30, 0, true); 
            cdrView.setUint16(32, 0, true); 
            cdrView.setUint16(34, 0, true); 
            cdrView.setUint16(36, 0, true); 
            cdrView.setUint32(38, 0, true); 
            cdrView.setUint32(42, offset, true); 

            cdr.set(nameBytes, 46);
            centralDirectory.push(cdr);

            offset += header.length + size;
        }

        const cdStartOffset = offset;
        let cdSize = 0;
        for (const cdr of centralDirectory) {
            parts.push(cdr);
            cdSize += cdr.length;
            offset += cdr.length;
        }

        const eocd = new Uint8Array(22);
        const eocdView = new DataView(eocd.buffer);

        eocdView.setUint32(0, 0x06054b50, true); 
        eocdView.setUint16(4, 0, true); 
        eocdView.setUint16(6, 0, true); 
        eocdView.setUint16(8, this.files.length, true); 
        eocdView.setUint16(10, this.files.length, true); 
        eocdView.setUint32(12, cdSize, true); 
        eocdView.setUint32(16, cdStartOffset, true); 
        eocdView.setUint16(20, 0, true); 

        parts.push(eocd);

        return new Blob(parts, { type: 'application/zip' });
    }

    crc32(data) {
        if (!this.crcTable) {
            this.crcTable = new Int32Array(256);
            for (let i = 0; i < 256; i++) {
                let c = i;
                for (let k = 0; k < 8; k++) {
                    c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
                }
                this.crcTable[i] = c;
            }
        }
        
        let crc = -1;
        for (let i = 0; i < data.length; i++) {
            crc = (crc >>> 8) ^ this.crcTable[(crc ^ data[i]) & 0xFF];
        }
        return (crc ^ (-1)) >>> 0;
    }
}