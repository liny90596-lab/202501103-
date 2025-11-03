/*
By Okazz 2025
*/
let palette = ['#e874ae', '#51A0FF', '#f33d15', '#f0f0f0', '#EBB62A', '#4ecdc4'];
let ctx;
let centerX, centerY;
let movers = [];
let gridCount = 32;
let shapes = [];
// 新增 quiz 相關狀態
let quizActive = false;
let resultActive = false;
// 原本的固定題庫改為由 CSV 載入
let questionBank = [];
let tableData;

// 新增 CSV 載入狀態與內建後備題庫
let csvLoaded = false;
const fallbackQuestionBank = [
    { q: '海綿寶寶是什麼顏色？', opts: ['白色','黃色','藍色','紅色'], a: 1 },
    { q: '米奇遇到問題會呼叫誰？', opts: ['土豆','高飛','唐老鴨','米妮'], a: 0 },
    { q: '哆啦a夢是什麼顏色？', opts: ['紫色','橘色','粉色','藍色'], a: 3 },
    { q: '誰不是蠟筆小新的好朋友？', opts: ['佐藤','風間','妮妮','小白'], a: 0 },
    { q: '柯南最常用麻醉針射誰？', opts: ['吉田步美','服部平次','毛利小五郎','灰原哀'], a: 2 },
    { q: '天線寶寶沒有哪個顏色？', opts: ['紅色','黃色','綠色','藍色'], a: 3 }
];

// 用 p5 的 loadTable 在 preload 中載入 CSV（避免 async preload 導致 p5 錯誤）
function preload() {
    // 嘗試以相對路徑載入 questions.csv（與 index.html 同目錄）
    // 使用 fetch 並完整處理錯誤，避免未捕捉的 promise rejection
    try {
        fetch('questions.csv')
        .then(res => {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.text();
        })
        .then(txt => {
            // 去除 BOM、處理換行，保留非空行
            if (!txt) throw new Error('empty file');
            txt = txt.replace(/^\uFEFF/, '');
            const lines = txt.replace(/\r/g, '').split('\n').map(s => s.trim()).filter(s => s.length > 0);
            if (lines.length <= 1) {
                throw new Error('no data rows');
            }

            // 簡單 CSV 解析器（支援雙引號與雙引號內的逗號）
            const parseLine = (line) => {
                const fields = [];
                let cur = '';
                let inQuote = false;
                for (let i = 0; i < line.length; i++) {
                    const ch = line[i];
                    if (ch === '"') {
                        // 連續兩個雙引號代表一個雙引號字元
                        if (inQuote && line[i + 1] === '"') {
                            cur += '"';
                            i++;
                        } else {
                            inQuote = !inQuote;
                        }
                    } else if (ch === ',' && !inQuote) {
                        fields.push(cur);
                        cur = '';
                    } else {
                        cur += ch;
                    }
                }
                fields.push(cur);
                return fields.map(f => f.trim());
            };

            const header = lines[0].split(',').map(h => h.replace(/"/g,'').trim());
            const map = { '選項A': 0, '選項B': 1, '選項C': 2, '選項D': 3 };

            questionBank = lines.slice(1).map(l => {
                const f = parseLine(l);
                // 欄位順序： 題目, 選項A, 選項B, 選項C, 選項D, 答案
                return {
                    q: f[0] || '',
                    opts: [f[1] || '', f[2] || '', f[3] || '', f[4] || ''],
                    a: map[(f[5] || '').replace(/"/g,'').trim()] !== undefined ? map[(f[5] || '').replace(/"/g,'').trim()] : 0
                };
            });

            csvLoaded = true;
            console.log('questions.csv 載入成功，共', questionBank.length, '筆題目');
        })
        .catch(err => {
            csvLoaded = false;
            console.warn('無法載入 questions.csv，將使用內建後備題庫。', err);
        });
    } catch (e) {
        csvLoaded = false;
        console.warn('preload fetch error:', e);
    }
}

function onCSVLoaded(tbl) {
    tableData = tbl;
    if (!tableData || tableData.getRowCount() === 0) {
        csvLoaded = false;
        console.warn('questions.csv 載入但無資料，使用內建後備題庫。');
        return;
    }
    const map = { '選項A': 0, '選項B': 1, '選項C': 2, '選項D': 3 };
    questionBank = tableData.getRows().map(r => {
        const ans = (r.getString('答案') || '').trim();
        return {
            q: r.getString('題目') || '',
            opts: [
                r.getString('選項A') || '',
                r.getString('選項B') || '',
                r.getString('選項C') || '',
                r.getString('選項D') || ''
            ],
            a: map[ans] !== undefined ? map[ans] : 0
        };
    });
    csvLoaded = true;
    console.log('questions.csv 載入成功，共 ' + questionBank.length + ' 筆題目');
}

function onCSVError(err) {
    console.warn('無法載入 questions.csv，使用內建後備題庫。', err);
    csvLoaded = false;
}

let quizQuestions = [];
let currentQ = 0;
let score = 0;
let optionRects = [];
let feedbackTimer = 0;
let feedbackType = ''; // 'correct' | 'wrong'
let awaitingNext = false;
let particles = [];

// 新增追蹤選取、使用者答案與必要 DOM 函式
let selectedIndex = -1;
let userAnswers = [];

// 開啟 / 關閉 iframe modal（index.html 有對應元素）
function openIframe(url) {
    const modal = document.getElementById('iframeModal');
    const frame = document.getElementById('contentFrame');
    if (!modal || !frame) return;
    frame.src = url;
    modal.classList.add('visible');
    modal.setAttribute('aria-hidden', 'false');
}

function closeIframe() {
    const modal = document.getElementById('iframeModal');
    const frame = document.getElementById('contentFrame');
    if (!modal || !frame) return;
    modal.classList.remove('visible');
    modal.setAttribute('aria-hidden', 'true');
    setTimeout(() => { frame.src = ''; }, 200);
}

function setup() {
    // 建立填滿視窗的畫布
    createCanvas(windowWidth, windowHeight);
    rectMode(CENTER);
    colorMode(HSB, 360, 100, 100, 100);
    ctx = drawingContext;
    centerX = width / 2;
    centerY = height / 2;
    // 使用最小邊長作為網格基準，保留原先方形視覺
    let w = min(width, height);
    createGrid(centerX, centerY, w);
    addMovers(centerX, centerY, w);

    // 綁定按鈕點擊事件
    setupModalControls();

    // 綁定「第一單元講義」點擊事件以開啟 iframe（若 DOM 存在）
    const s1 = document.getElementById('link-s1');
    if (s1) {
        const url = 'https://hackmd.io/@BAqJArQbQ7GhqcylqCAvSA/S1qFpEColg';
        s1.addEventListener('click', function (e) {
            e.preventDefault();
            openIframe(url);
        });
    }

    // 綁定 modal 的關閉與背景點擊行為
    const modal = document.getElementById('iframeModal');
    if (modal) {
        // 點擊遮罩（非 iframe-wrap）關閉
        modal.addEventListener('click', function (e) {
            if (e.target === modal) closeIframe();
        });

        const btn = document.getElementById('iframeClose');
        if (btn) btn.addEventListener('click', closeIframe);

        // 防止點擊 iframe-wrap 時冒泡至遮罩
        const wrap = modal.querySelector('.iframe-wrap');
        if (wrap) wrap.addEventListener('click', function (e) { e.stopPropagation(); });
    }
}

function windowResized() {
	// 當視窗大小改變時重新調整畫布與內容
	resizeCanvas(windowWidth, windowHeight);
	centerX = width / 2;
	centerY = height / 2;
	// 重新建立 shapes 與 movers，避免延續舊的座標
	shapes = [];
	movers = [];
	let w = min(width, height);
	createGrid(centerX, centerY, w);
	addMovers(centerX, centerY, w);
}

// 根據滑鼠位置顯示/隱藏側邊選單
function updateMenuVisibility() {
	const menu = document.getElementById('sideMenu');
	if (!menu) return;

	// 在 p5 中，mouseX 以畫布左上為 (0,0)。
	// 當滑鼠 X 座標小於等於 100 時，顯示選單。
	// 若滑鼠不在左側區域但正在懸停選單上，保持顯示，否則隱藏。
	const inLeftZone = (typeof mouseX !== 'undefined') && mouseX <= 100;

	if (inLeftZone) {
		menu.classList.add('visible');
		menu.setAttribute('aria-hidden', 'false');
	} else {
		// 若使用者仍然把滑鼠移到選單上，維持顯示
		const hovered = menu.matches(':hover');
		if (!hovered) {
			menu.classList.remove('visible');
			menu.setAttribute('aria-hidden', 'true');
		}
	}
}

function draw() {
	background('#000000');

	for (let i of movers) {
		i.run();
	}

	noStroke();
	for (let i of shapes) {
		fill('#ffffff88');
		circle(i.x, i.y, i.w);
	}

	// 更新側邊選單的顯示狀態（若存在於 DOM 中）
	updateMenuVisibility();

	// 若測驗啟動，覆蓋畫面繪製題目
	if (quizActive) {
		drawQuiz();
	} else if (resultActive) {
		drawResult();
	}
}

function easeInOutQuint(x) {
	return x < 0.5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
}

function addMovers(x, y, w) {
	let cellW = w / gridCount;
	for (let i = 0; i < gridCount; i++) {
		for (let j = 0; j < gridCount; j++) {
			let cellX = j * cellW + cellW / 2 + x - (w / 2);
			let cellY = i * cellW + cellW / 2 + y - (w / 2);
			if (random() > 0.5) {
				movers.push(new Mover(cellX, cellY, cellW));
			}
		}
	}
}

function createGrid(x, y, w) {
	let cellW = w / gridCount;
	for (let i = 0; i < gridCount; i++) {
		for (let j = 0; j < gridCount; j++) {
			let cellX = j * cellW + cellW / 2 + x - (w / 2);
			let cellY = i * cellW + cellW / 2 + y - (w / 2);
			shapes.push({ x: cellX, y: cellY, w: cellW * 0.2 });
		}
	}
}

/*------------------------------------------------------------------------------------------*/

class Mover {
	constructor(x, y, d) {
		this.x = x;
		this.y = y;
		this.d = d;
		this.restTime = int(random(300));
		this.timings = [];
		let t = 0;
		for (let i = 0; i < 10; i++) {
			this.timings.push(t);
			t += 8;
		}

		this.curX1 = this.x;
		this.curY1 = this.y;
		this.curX2 = this.x;
		this.curY2 = this.y;

		this.init();

		this.clrs = palette.slice();
		shuffle(this.clrs, true);

		this.circleD = this.d * 0.6;
	}

	show() {
		strokeWeight(this.circleD);
		stroke(this.clrs[1]);
		line(this.curX1, this.curY1, this.curX2, this.curY2);


	}

	update() {
		if (this.timings[0] < this.timer && this.timer < this.timings[3]) {
			let nrm = norm(this.timer, this.timings[0], this.timings[3] - 1);
			this.curX1 = lerp(this.orgX, this.tgtX, easeInOutQuint(nrm));
			this.curY1 = lerp(this.orgY, this.tgtY, easeInOutQuint(nrm));
		}
		if (this.timings[1] < this.timer && this.timer < this.timings[4]) {
			let nrm = norm(this.timer, this.timings[1], this.timings[4] - 1);
			this.curX2 = lerp(this.orgX, this.tgtX, easeInOutQuint(nrm));
			this.curY2 = lerp(this.orgY, this.tgtY, easeInOutQuint(nrm));
		}
		if (this.timings[4] < this.timer) {
			this.init();
		}
		this.timer++
	}

	init() {
		this.timer = 0;
		this.orgX = this.curX1;
		this.orgY = this.curY1;
		let r = floor(random(4)) * this.d;
		do {
			this.direction = int(random(4)) * (TAU / 4);
			this.tgtX = this.orgX + r * cos(this.direction);
			this.tgtY = this.orgY + r * sin(this.direction);
		} while (
			this.tgtX < 0 || this.tgtX > width ||
			this.tgtY < 0 || this.tgtY > height
		);
		this.timer = -this.restTime;
	}

	run() {
		this.show();
		this.update();
	}
}

// --- iframe modal 控制 ---
function setupModalControls() {
	// 綁定「第一單元作品」點擊事件
	const workLink = document.getElementById('link-work');
	if (workLink) {
		const url = 'https://liny90596-lab.github.io/20251020/';
		workLink.addEventListener('click', function(e) {
			e.preventDefault();
			openIframe(url);
		});
	}

	// 綁定「測驗系統」：優先使用 id=link-quiz，若不存在則以連結文字尋找並綁定
    const quizLink = document.getElementById('link-quiz');
    if (quizLink) {
        quizLink.addEventListener('click', function (e) {
            e.preventDefault();
            startQuiz();
        });
    } else {
        const anchors = document.querySelectorAll('#sideMenu a, nav a, a');
        for (let el of anchors) {
            if (el.textContent && el.textContent.trim() === '測驗系統') {
                el.addEventListener('click', function(e) {
                    e.preventDefault();
                    startQuiz();
                });
                // 加上 id 方便除錯與未來使用
                el.id = 'link-quiz';
                break;
            }
        }
    }

    // 綁定 modal 的關閉行為（iframe modal 既有）
    const modal = document.getElementById('iframeModal');
    if (modal) {
        // 點擊遮罩關閉
        modal.addEventListener('click', function(e) {
            if (e.target === modal) closeIframe();
        });

        // 點擊關閉按鈕關閉
        const btn = document.getElementById('iframeClose');
        if (btn) btn.addEventListener('click', closeIframe);

        // 防止點擊 iframe-wrap 時冒泡至遮罩
        const wrap = modal.querySelector('.iframe-wrap');
        if (wrap) wrap.addEventListener('click', function(e) {
            e.stopPropagation();
        });
    }
}

// quiz 功能：開始測驗（改为保护没有载入 CSV 的情况）
function startQuiz() {
    // 若 CSV 未載入或題庫為空，使用內建題庫作為後備
    if (!csvLoaded || !questionBank || questionBank.length === 0) {
        questionBank = fallbackQuestionBank.slice();
        csvLoaded = true;
        console.warn('使用內建後備題庫（questions.csv 未載入或找不到）。');
    }

    // 隨機選 4 題（不重複），若題數少則全部使用
    let bank = questionBank.slice();
    shuffle(bank, true);
    const take = min(4, bank.length);
    quizQuestions = bank.slice(0, take);
    currentQ = 0;
    score = 0;
    quizActive = true;
    resultActive = false;
    awaitingNext = false;
    feedbackTimer = 0;
    feedbackType = '';
    optionRects = [];
    particles = [];
}

// 繪製 quiz overlay（在 draw() 中被呼叫） - 強化正誤特效與標示
function drawQuiz() {
    // 半透明遮罩
    push();
    noStroke();
    fill(0, 0, 0, 60);
    rectMode(CORNER);
    rect(0, 0, width, height);
    pop();

    // 內容區
    let boxW = min(width * 0.7, 900);
    let boxH = min(height * 0.6, 420);
    let bx = centerX;
    let by = centerY - 20;

    // 取得目前題目（確保 q 已定義）
    if (!quizQuestions || quizQuestions.length === 0) return;
    let q = quizQuestions[currentQ];

    push();
    rectMode(CENTER);
    fill('#111111ee');
    stroke('#ffffff22');
    strokeWeight(2);
    translate(bx, by);
    rect(0, 0, boxW, boxH, 12);

    // 題目：黑色方塊，字體放大置中（放在選項上方）
    let padding = 30;
    let qBoxW = boxW - padding * 2;
    let qBoxH = 120; // 增高題目區
    let qBoxX = 0;
    let qBoxY = -boxH / 2 + padding + qBoxH / 2;
    push();
    rectMode(CENTER);
    noStroke();
    fill(0); // 黑色方塊
    rect(qBoxX, qBoxY, qBoxW, qBoxH, 8);
    // 題目文字：放大
    fill(255);
    textAlign(CENTER, CENTER);
    textSize(32); // 調大題目字
    text(q.q, qBoxX, qBoxY, qBoxW - 24, qBoxH - 16);
    pop();

    // 選項（起始 Y 調整到題目方塊下方）
    let optH = 60;
    let gap = 16;
    let startY = qBoxY + qBoxH / 2 + 18; // 與題目區有間距
    optionRects = [];
    for (let i = 0; i < q.opts.length; i++) {
        // ox 為相對於 box 左邊的左緣位置
        let ox = -boxW / 2 + padding;           // left edge
        let oyTop = startY + i * (optH + gap); // top edge
        let ow = boxW - padding * 2;
        let rectCenterX = ox + ow / 2;
        let rectCenterY = oyTop + optH / 2;

        // 震動效果（錯誤時選項抖動）
        let shakeX = 0;
        if (feedbackTimer > 0 && feedbackType === 'wrong' && selectedIndex === i) {
            shakeX = random(-6, 6);
        }

        // 判斷樣式：預設白底；若使用者已選且正在顯示反饋，套用不同樣式
        let isSelected = (selectedIndex === i);
        let isCorrectOpt = (i === q.a);
        let bgColor = color(255);
        let strokeColor = color(0, 0, 0, 20);
        let textCol = color(0, 0, 0);

        if (feedbackTimer > 0) {
            if (feedbackType === 'correct' && isSelected) {
                bgColor = color(120, 60, 95); // 綠
                strokeColor = color(120, 60, 60);
                textCol = color(0, 0, 100);
            } else if (feedbackType === 'wrong') {
                if (isSelected) {
                    bgColor = color(0, 80, 95); // 紅
                    strokeColor = color(350, 80, 60);
                    textCol = color(0, 0, 100);
                }
                if (isCorrectOpt && !isSelected) {
                    // 淡綠提示正確答案
                    bgColor = lerpColor(bgColor, color(120, 80, 95), 0.25);
                    strokeColor = lerpColor(strokeColor, color(90, 80, 60), 0.25);
                }
            }
        }

        // 繪製白色長方形（以中心為基準），並將整體往 shakeX 位移
        push();
        translate(shakeX, 0);
        rectMode(CENTER);
        noStroke();
        fill(bgColor);
        rect(rectCenterX, rectCenterY, ow, optH, 8);

        // 外框
        stroke(strokeColor);
        strokeWeight(1.5);
        noFill();
        rect(rectCenterX, rectCenterY, ow, optH, 8);

        // 選項文字：置中顯示在長方形中
        noStroke();
        fill(textCol);
        textSize(18);
        textAlign(CENTER, CENTER);
        text(q.opts[i], rectCenterX, rectCenterY);

        // 正/錯符號（若有反饋）
        if (feedbackTimer > 0) {
            if (isSelected && feedbackType === 'correct') {
                fill(0, 200, 120);
                textAlign(RIGHT, CENTER);
                text('✓', rectCenterX + ow / 2 - 16, rectCenterY);
            } else if (isSelected && feedbackType === 'wrong') {
                fill(255, 80, 80);
                textAlign(RIGHT, CENTER);
                text('✕', rectCenterX + ow / 2 - 16, rectCenterY);
            } else if (!isSelected && isCorrectOpt && feedbackType === 'wrong') {
                fill(0, 200, 120);
                textAlign(RIGHT, CENTER);
                text('✓', rectCenterX + ow / 2 - 16, rectCenterY);
            }
        }
        pop();

        // 儲存可點擊區域（轉成畫布座標，中心式）
        optionRects.push({
            x: bx + rectCenterX, // 畫布座標中心 x
            y: by + rectCenterY, // 畫布座標中心 y
            w: ow,
            h: optH,
            idx: i
        });
    }

    // 分數提示（暫時顯示目前得分）
    fill(0, 0, 100);
    textAlign(RIGHT, TOP);
    textSize(18);
    text('目前得分：' + score, boxW / 2 - padding, -boxH / 2 + padding);

    pop();

    // 反饋訊息
    if (feedbackTimer > 0) {
        drawFeedback(q.a === selectedIndex);
    }
}

// 繪製結果畫面
function drawResult() {
    // 半透明遮罩
    push();
    noStroke();
    fill(0, 0, 0, 60);
    rectMode(CORNER);
    rect(0, 0, width, height);
    pop();

    // 內容區
    let boxW = min(width * 0.7, 900);
    let boxH = min(height * 0.6, 420);
    let bx = centerX;
    let by = centerY - 20;

    push();
    rectMode(CENTER);
    fill('#111111ee');
    stroke('#ffffff22');
    strokeWeight(2);
    translate(bx, by);
    rect(0, 0, boxW, boxH, 12);

    // 結果標題
    textAlign(CENTER, TOP);
    noStroke();
    fill(210, 50, 95);
    textSize(24);
    let titleY = -boxH/2 + 30;
    text('測驗結果', 0, titleY);

    // 分數
    textSize(32);
    let scoreText = '你的分數：' + score + ' / ' + quizQuestions.length;
    let scoreY = titleY + 50;
    text(scoreText, 0, scoreY);

    // 逐題結果
    let optY = scoreY + 80;
    let gap = 12;
    for (let i = 0; i < quizQuestions.length; i++) {
        let q = quizQuestions[i];
        let isCorrect = (q.a === userAnswers[i]);
        let resultText = (isCorrect ? '✔️' : '❌') + ' ' + q.q;

        // 顯示所有選項（結果回顧）
        let opts = q.opts.join(' / ');

        textSize(20);
        let y = optY + i * (20 + gap);
        fill(isCorrect ? color(0, 180, 0) : color(255, 0, 0));
        text(resultText, 0, y);
        textSize(16);
        textAlign(LEFT);
        text('選項：' + opts, 10, y + 18);
    }
    pop();

    // 重啟提示
    if (awaitingNext) {
        drawRestartPrompt();
    }
}

// 繪製反饋訊息
function drawFeedback(isCorrect) {
    let q = quizQuestions[currentQ];
    let feedbackText = isCorrect ? '答對了！' : '答錯了！';
    let textColor = isCorrect ? color(0, 180, 0) : color(255, 0, 0);

    push();
    textAlign(CENTER, CENTER);
    noStroke();
    fill(textColor);
    textSize(28);
    let fx = width / 2;
    let fy = height / 2;
    text(feedbackText, fx, fy);

    // 顯示正確答案（加強學習效果）
    if (!isCorrect) {
        textSize(22);
        fill(255, 255, 0);
        text('正確答案：' + q.opts[q.a], fx, fy + 40);
    }
    pop();

    feedbackTimer--;
    if (feedbackTimer <= 0) {
        awaitingNext = true;
    }
}

// 繪製重啟提示
function drawRestartPrompt() {
    let textColor = color(255, 255, 255, 200);
    push();
    textAlign(CENTER, CENTER);
    noStroke();
    fill(textColor);
    textSize(22);
    let fx = width / 2;
    let fy = height / 2 + 100;
    text('點擊任意處返回主畫面', fx, fy);
    pop();

    // 點擊任意處返回主畫面
    if (mouseIsPressed) {
        location.reload();
    }
}

// 處理滑鼠點擊：在測驗中判斷選項，或在結果畫面處理重試
function mousePressed() {
    // 若 quizActive，判斷是否在選項上（避免在反饋期間重複點選）
    if (quizActive && !awaitingNext && quizQuestions.length > 0) {
        let boxW = min(width * 0.7, 900);
        let boxH = min(height * 0.6, 420);
        let bx = centerX;
        let by = centerY - 20;

        // 與 drawQuiz 中相同的選項計算
        let padding = 30;
        let optH = 60;
        let gap = 16;
        let startY = -boxH/2 + 120;

        for (let i = 0; i < quizQuestions[currentQ].opts.length; i++) {
            let ox = -boxW/2 + padding;
            let oy = startY + i * (optH + gap);
            let ow = boxW - padding*2;
            // draw 中以 rectMode(CENTER) 並 translate(bx,by)
            let centerRectX = bx + ox;
            let centerRectY = by + oy;
            let left = centerRectX - ow/2;
            let right = centerRectX + ow/2;
            let top = centerRectY - optH/2;
            let bottom = centerRectY + optH/2;

            if (mouseX >= left && mouseX <= right && mouseY >= top && mouseY <= bottom) {
                // 已點選
                selectedIndex = i;
                // 紀錄答案
                userAnswers[currentQ] = i;
                const q = quizQuestions[currentQ];
                if (i === q.a) {
                    score += 25;
                    feedbackType = 'correct';
                    feedbackTimer = 30;
                } else {
                    feedbackType = 'wrong';
                    feedbackTimer = 30;
                }
                awaitingNext = true;

                // 等待短暫效果後進入下一題或顯示結果
                setTimeout(() => {
                    selectedIndex = -1;
                    feedbackTimer = 0;
                    feedbackType = '';
                    currentQ++;
                    awaitingNext = false;
                    if (currentQ >= quizQuestions.length) {
                        quizActive = false;
                        resultActive = true;
                    }
                }, 700);

                return false; // 阻止 p5 預設
            }
        }
    }

    // 在結果畫面點擊可重新開始（或回到主畫面）
    if (resultActive) {
        // 直接重設並開始新一輪
        resultActive = false;
        startQuiz();
    }
}

// 使用 optionRects 判斷點擊（確保與顯示矩形一致）
function mousePressed() {
    // 若 quizActive，且不是正在等待下一步，使用 optionRects 判斷
    if (quizActive && !awaitingNext && optionRects && optionRects.length > 0) {
        for (let r of optionRects) {
            let left = r.x - r.w / 2;
            let right = r.x + r.w / 2;
            let top = r.y - r.h / 2;
            let bottom = r.y + r.h / 2;
            if (mouseX >= left && mouseX <= right && mouseY >= top && mouseY <= bottom) {
                // 點選該白色方格
                selectedIndex = r.idx;
                userAnswers[currentQ] = selectedIndex;
                const q = quizQuestions[currentQ];
                if (selectedIndex === q.a) {
                    score += 25;
                    feedbackType = 'correct';
                    feedbackTimer = 40;
                } else {
                    feedbackType = 'wrong';
                    feedbackTimer = 40;
                }
                awaitingNext = true;

                setTimeout(() => {
                    selectedIndex = -1;
                    feedbackTimer = 0;
                    feedbackType = '';
                    currentQ++;
                    awaitingNext = false;
                    if (currentQ >= quizQuestions.length) {
                        quizActive = false;
                        resultActive = true;
                    }
                }, 900);

                return false;
            }
        }
    }

    // 結果畫面點擊重新開始
    if (resultActive) {
        resultActive = false;
        startQuiz();
    }
}