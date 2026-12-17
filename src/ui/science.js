/**
 * "Khoa học / Science" section: how the analysis and the race strategy are calculated and simulated.
 * Text in Vietnamese and English; every chart is drawn from the model's own functions, so the page
 * always shows what the code does.
 */
import {
  minettiCost, gradeFactor, TECHNICALITY, MODES, STOP_PROFILES, STOP_LATE, stopSecFor, FATIGUE_PLATEAU, UPHILL_FATIGUE,
  CLIMB_EFFORT_STEP, fmtPace,
} from '../core/strategy.js';
import { sustainableIntensity, SUSTAINABLE, TERRAIN, effCost, DRIFT_MAX, DRIFT_MIN, ECON_DRIFT } from '../core/physiology.js';
import { $ } from './dom.js';

// ---------------------------------------------------------------- tiny SVG line chart
const C = { grid: '#2a302c', axis: '#8f9a92', lime: '#d7f23a', pink: '#ff7aa2', blue: '#4aa8ff', orange: '#ff8a12', green: '#2fbf3a', muted: '#7d8a80' };

function lineChart({ series, xDomain, yDomain, xTicks, yTicks, xFmt = String, yFmt = String, xLabel = '', yLabel = '', marks = [], logX = false, w = 520, h = 240 }) {
  const pad = { l: 58, r: 14, t: 12, b: 34 };
  const lx = (v) => (logX ? Math.log(v) : v);
  const X = (v) => pad.l + (lx(v) - lx(xDomain[0])) / (lx(xDomain[1]) - lx(xDomain[0])) * (w - pad.l - pad.r);
  const Y = (v) => h - pad.b - (v - yDomain[0]) / (yDomain[1] - yDomain[0]) * (h - pad.t - pad.b);
  let g = '';
  for (const t of yTicks) g += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="${C.grid}"/><text x="${pad.l - 6}" y="${Y(t) + 4}" text-anchor="end">${yFmt(t)}</text>`;
  for (const t of xTicks) g += `<line x1="${X(t)}" x2="${X(t)}" y1="${pad.t}" y2="${h - pad.b}" stroke="${C.grid}"/><text x="${X(t)}" y="${h - pad.b + 14}" text-anchor="middle">${xFmt(t)}</text>`;
  const lines = series.map(s => {
    const d = s.points.map(([x, y], k) => `${k ? 'L' : 'M'}${X(x).toFixed(1)},${Y(Math.max(yDomain[0], Math.min(yDomain[1], y))).toFixed(1)}`).join('');
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>`;
  }).join('');
  const dots = marks.map(m => `<circle cx="${X(m.x)}" cy="${Y(m.y)}" r="3.5" fill="${m.color || C.lime}"/>${m.label ? `<text x="${X(m.x) - 7}" y="${Y(m.y) + 4}" text-anchor="end" fill="${m.color || C.lime}" font-weight="700">${m.label}</text>` : ''}`).join('');
  const legend = series.filter(s => s.name).map(s =>
    `<span><i style="border-top:2px ${s.dash ? 'dashed' : 'solid'} ${s.color}"></i>${s.name}</span>`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" class="sci-chart" role="img"><g class="ax" fill="${C.axis}" font-size="11">${g}
    <text x="${(w + pad.l) / 2}" y="${h - 4}" text-anchor="middle">${xLabel}</text>
    <text transform="translate(12,${(h - pad.b + pad.t) / 2}) rotate(-90)" text-anchor="middle">${yLabel}</text></g>
    ${lines}${dots}</svg>${legend ? `<div class="sci-legend">${legend}</div>` : ''}`;
}

const range = (a, b, n) => Array.from({ length: n + 1 }, (_, k) => a + (b - a) * k / n);

function chartEnergy(L) {
  const gr = range(-40, 40, 160);
  return lineChart({
    series: [
      { name: L.cMinetti, color: C.blue, points: gr.map(g => [g, minettiCost(g / 100) / 3.6]) },
      { name: L.cFactor, color: C.lime, points: gr.map(g => [g, gradeFactor(g, TECHNICALITY.mixed)]) },
      { name: L.cTrail, color: C.pink, dash: '5 4', points: gr.map(g => [g, effCost(g, 'mixed') / 3.6]) },
    ],
    xDomain: [-40, 40], yDomain: [0, 4.5], xTicks: [-40, -30, -20, -10, 0, 10, 20, 30, 40], yTicks: [0, 1, 2, 3, 4],
    xFmt: (v) => `${v}%`, yFmt: (v) => `${v}×`, xLabel: L.xGrade, yLabel: L.yVsFlat,
    marks: [12, 18, 25].map(g => ({ x: g, y: gradeFactor(g), label: `${gradeFactor(g).toFixed(1)}×` })),
  });
}

function chartFatigue(L, f = 0.10) {
  const xs = range(0, 1, 100);
  const fat = (x, up) => 1 + f * Math.min(1, x / FATIGUE_PLATEAU) * (up ? UPHILL_FATIGUE : 1);
  return lineChart({
    series: [
      { name: L.cFlatDown, color: C.orange, points: xs.map(x => [x * 100, fat(x, false)]) },
      { name: L.cUphill, color: C.green, points: xs.map(x => [x * 100, fat(x, true)]) },
    ],
    xDomain: [0, 100], yDomain: [1, 1 + f * 1.2], xTicks: [0, 25, 50, 75, 90, 100], yTicks: [1, 1 + f / 2, 1 + f],
    xFmt: (v) => `${v}%`, yFmt: (v) => `×${v.toFixed(2)}`, xLabel: L.xCourse, yLabel: L.yTime,
  });
}

function chartSustain(L) {
  const hs = range(Math.log(1), Math.log(50), 120).map(Math.exp);
  return lineChart({
    series: [{ name: L.cHold, color: C.pink, points: hs.map(h => [h, sustainableIntensity(h * 60) * 100]) }],
    xDomain: [1, 50], yDomain: [30, 95], xTicks: [1, 2.5, 6.3, 11.6, 25, 50], yTicks: [40, 50, 60, 70, 80, 90], logX: true,
    xFmt: (v) => `${v}h`, yFmt: (v) => `${v}%`, xLabel: L.xHours, yLabel: L.yHrr,
    marks: SUSTAINABLE.slice(1, 5).map(([m, v]) => ({ x: m / 60, y: v * 100, color: C.lime })),
  });
}

function chartStops(L) {
  const xs = range(0, 1, 20);
  return lineChart({
    series: [
      { name: 'water', color: C.blue, points: xs.map(x => [x * 100, stopSecFor('typical', 'water', x) / 60]) },
      { name: 'aid', color: C.lime, points: xs.map(x => [x * 100, stopSecFor('typical', 'aid', x) / 60]) },
      { name: 'major', color: C.orange, points: xs.map(x => [x * 100, stopSecFor('typical', 'major', x) / 60]) },
    ],
    xDomain: [0, 100], yDomain: [0, 10], xTicks: [0, 25, 50, 75, 100], yTicks: [0, 2, 4, 6, 8, 10],
    xFmt: (v) => `${v}%`, yFmt: (v) => `${v}′`, xLabel: L.xCourse, yLabel: L.yStop,
  });
}

// ---------------------------------------------------------------- text
const T = {
  vi: {
    title: 'Khoa học phía sau chiến thuật',
    lead: 'Phần này giải thích ứng dụng tính toán và mô phỏng chiến thuật như thế nào: từ file GPX tới từng đoạn 100 m, thời gian, nhịp tim và lời khuyên. Mọi biểu đồ dưới đây được vẽ trực tiếp từ các hàm của mô hình, nên luôn khớp với cách ứng dụng tính.',
    toc: 'Mục lục', refs: 'Tài liệu tham khảo đầy đủ: README → References',
    xGrade: 'độ dốc', yVsFlat: 'so với đường bằng', cMinetti: 'Minetti C(i) ÷ 3.6', cFactor: 'hệ số thời gian (trail trung bình)', cTrail: 'chi phí năng lượng trên trail',
    xCourse: 'tiến độ cung đường', yTime: 'hệ số thời gian', cFlatDown: 'đường bằng / xuống dốc', cUphill: 'lên dốc',
    xHours: 'thời gian đua (thang log)', yHrr: '% dự trữ nhịp tim', cHold: 'cường độ giữ được',
    yStop: 'phút dừng', try: 'Thử độ dốc', tryPace: 'với pace đường bằng 7:50/km',
    sections: [
      {
        id: 'sci-pipeline', h: '1. Quy trình: từ dữ liệu tới chiến thuật',
        body: `<ol class="flow"><li><b>GPX</b> → toạ độ, độ cao, các trạm (waypoint)</li><li><b>Hồ sơ độ cao</b>: đo khoảng cách, chia lưới đều 10 m, làm mượt 60 m</li><li><b>Đoạn dốc</b>: điểm đổi chiều, gộp, cắt phần bằng, xếp hạng</li><li><b>Kế hoạch</b>: 100 m một đoạn → thời gian theo độ dốc, mệt mỏi, trạm dừng → giải theo mục tiêu</li><li><b>Sinh lý</b> (tuỳ chọn): VO2 → %dự trữ → nhịp tim, năng lượng, ước tính theo thể lực</li><li><b>Lời khuyên & xuất file</b>: luật dựa trên số liệu kế hoạch</li></ol>
        <p>Toàn bộ tính toán chạy trong trình duyệt (và Node CLI); chỉ độ cao DEM và thời tiết gọi Open-Meteo khi bạn bấm nút.</p>`,
      },
      {
        id: 'sci-course', h: '2. Xử lý cung đường',
        body: `<p><b>Khoảng cách</b> giữa hai điểm dùng công thức haversine (bán kính Trái Đất 6 371 008.8 m). Hồ sơ được chia lại thành lưới đều <b>10 m</b>, sau đó độ cao được <b>làm mượt trung bình trượt 60 m</b> để loại nhiễu GPS. Nếu không làm mượt, nhiễu tạo ra những đoạn "dốc 30–40%" giả chỉ dài vài mét và làm phồng tổng độ cao leo.</p>
        <p><b>Tìm đoạn dốc</b>: một đỉnh chỉ được tính khi hồ sơ đã xuống thấp hơn nó ít nhất 10 m (trễ, <i>hysteresis</i>), nên các gò nhỏ không chia cắt con dốc. Hai dốc liền nhau được gộp nếu chỗ trũng giữa chúng ≤ 20% độ leo của dốc nhỏ hơn. Phần đầu và cuối bằng phẳng (dưới 2%) được cắt bỏ. Đoạn được giữ khi leo ≥ 50 m và dốc trung bình ≥ 3%.</p>
        <div class="formula">FIETS = H² / (10 · D) &nbsp;&nbsp;(H = độ leo m, D = độ dài m)</div>
        <p>Chỉ số FIETS thưởng độ <i>gắt</i> hơn độ <i>dài</i>, nên dùng để xếp hạng "đoạn gắt nhất". Hạng Cat 4 → HC theo kiểu Strava: độ dài × dốc trung bình.</p>`,
      },
      {
        id: 'sci-energy', h: '3. Chi phí năng lượng theo độ dốc (Minetti 2002)',
        body: `<p>Minetti và cộng sự đo trên máy chạy nghiêng năng lượng (J) để di chuyển 1 kg cơ thể đi 1 m ở từng độ dốc <i>i</i>:</p>
        <div class="formula">C(i) = 155.4 i⁵ − 30.4 i⁴ − 43.3 i³ + 46.3 i² + 19.5 i + 3.6 &nbsp;J/kg/m</div>
        <p>Trên đường bằng C = 3.6. Ứng dụng giả định bạn giữ <b>nỗ lực đều</b>: thời gian mỗi mét tỉ lệ với chi phí năng lượng, nên <b>hệ số thời gian = C(i) / 3.6</b>. Ở dốc 12% bạn mất ~1.8× thời gian đường bằng, 18% ~2.3×, 25% ~3.0×.</p>
        <p><b>Xuống dốc</b>: về năng lượng có thể chạy rất nhanh, nhưng trên trail bị giới hạn bởi kỹ thuật và an toàn. Vì vậy hệ số có <b>sàn</b> theo địa hình: dễ ${TECHNICALITY.smooth}, trung bình ${TECHNICALITY.mixed}, kỹ thuật ${TECHNICALITY.technical} (tức xuống dốc nhanh nhất ~${(1 / TECHNICALITY.smooth).toFixed(2)}× / ${(1 / TECHNICALITY.mixed).toFixed(2)}× / ${(1 / TECHNICALITY.technical).toFixed(2)}× tốc độ đường bằng).</p>`,
        chart: 'energy', tryIt: true,
      },
      {
        id: 'sci-modes', h: '4. Chạy hay đi bộ',
        body: `<p>Ở dốc gắt, đi bộ nhanh (power-hike) tốn ít năng lượng hơn chạy ở cùng tốc độ, và trên đường bằng tốc độ đi bộ kinh tế nhất khoảng 1.5–1.6 m/s. Ứng dụng chọn cách di chuyển theo cả độ dốc và tốc độ kế hoạch:</p>
        <table class="sci-table"><tr><th>Điều kiện</th><th>Cách đi</th></tr>
        <tr><td>dốc &lt; ${MODES.mixed}%</td><td>chạy</td></tr>
        <tr><td>${MODES.mixed}–${MODES.hike}%, tốc độ ≥ ${MODES.walkSpeed} m/s</td><td>chạy/đi bộ xen kẽ</td></tr>
        <tr><td>≥ ${MODES.hike}%, hoặc ${MODES.mixed}–${MODES.hike}% chậm hơn ${MODES.walkSpeed} m/s (≈ ${fmtPace(1000 / MODES.walkSpeed)}/km)</td><td>đi bộ dốc (gậy)</td></tr>
        <tr><td>xuống, và ≤ ${MODES.steepDown}%</td><td>chạy xuống / xuống dốc gắt</td></tr></table>`,
      },
      {
        id: 'sci-fatigue', h: '5. Mệt mỏi và chiến lược chia tốc độ',
        body: `<p>Dữ liệu GPS từ các giải ultra địa hình cho thấy tốc độ giảm dần tới khoảng 70–90% cuộc đua rồi tăng nhẹ ở đoạn cuối; và tốc độ lên dốc giảm ít hơn đường bằng và xuống dốc (Kerhervé 2015, 2016). Mô hình:</p>
        <div class="formula">mệt(x) = 1 + f · min(1, x / ${FATIGUE_PLATEAU}) · (lên dốc ? ${UPHILL_FATIGUE} : 1)</div>
        <p><i>x</i> là tiến độ (0–1), <i>f</i> là "chiến lược chia tốc độ": +10% mặc định (chậm dần), 0 (đều), hoặc âm (chia âm, nửa sau nhanh hơn).</p>
        <p><b>Kiểu VĐV</b>: phần "phí lên dốc" (hệ số − 1) được nhân 1 ∓ ${CLIMB_EFFORT_STEP} (mạnh lên dốc / tiết kiệm). Tổng thời gian vẫn đúng mục tiêu; các đoạn khác tự bù.</p>`,
        chart: 'fatigue',
      },
      {
        id: 'sci-solve', h: '6. Giải bài toán thời gian',
        body: `<p>Cung đường chia thành các đoạn 100 m, luôn ngắt đúng tại trạm. Mỗi đoạn có <b>trọng số</b> = độ dài (km) × hệ số dốc × mệt. Thời gian đoạn = trọng số × <i>p</i>, với <i>p</i> là pace đường bằng. Vì tổng thời gian tuyến tính theo <i>p</i>, mục tiêu có đúng một nghiệm:</p>
        <div class="formula">p = (mục tiêu − dừng − chặng khoá − đoạn giới hạn HR) / Σ trọng số còn lại</div>
        <p><b>Khoá chặng</b>: chặng bạn nhập thời gian được giữ đúng tới từng giây; các chặng còn lại chia phần thời gian còn lại. <b>Giới hạn HR</b>: đoạn nào nhịp tim ước tính vượt giới hạn được gán thời gian <i>tại</i> giới hạn, rồi giải lại (lặp tới khi ổn định). Nếu không còn thời gian cho phần còn lại, kế hoạch báo không khả thi.</p>
        <p><b>km-effort</b> (ITRA) = km + D+/100, dùng để so sánh độ khó giữa các cung đường.</p>`,
      },
      {
        id: 'sci-stops', h: '7. Thời gian dừng ở trạm',
        body: `<p>Dừng cố định ở mọi trạm là không thực tế. Mỗi trạm:</p>
        <div class="formula">dừng = cơ bản(kiểu dừng, loại trạm) × (1 + ${STOP_LATE} × tiến độ)</div>
        <table class="sci-table"><tr><th>Kiểu dừng</th><th>nước</th><th>tiếp tế</th><th>trạm lớn</th></tr>
        ${Object.entries(STOP_PROFILES).map(([k, v]) => `<tr><td>${k}</td><td>${v.water}′</td><td>${v.aid}′</td><td>${v.major}′</td></tr>`).join('')}</table>
        <p>Mức cơ bản theo hướng dẫn huấn luyện (2–4 phút ở trạm vừa, 5–10 phút ở trạm lớn có thay đồ). Về cuối dừng lâu hơn vì ăn nhiều hơn, xử lý vấn đề và quyết định chậm hơn (+30% là giả định).</p>`,
        chart: 'stops',
      },
      {
        id: 'sci-fuel', h: '8. Dinh dưỡng và nước',
        body: `<p>Mặc định 60 g carb, 500 ml nước và 400 mg natri mỗi giờ di chuyển; mỗi chặng tính lượng cần mang tới trạm kế tiếp. ISSN khuyên natri &gt; 575 mg/l dịch. 60–90 g carb/giờ là mức thường khuyến nghị, nhưng thực tế nhiều người chỉ ăn được 20–60 g/giờ, nên cần tập ăn trong buổi chạy dài trước khi đặt mục tiêu cao. Với hồ sơ VĐV, ứng dụng ước tính kcal tiêu hao và phần carb bù được: phần còn lại đến từ mỡ và glycogen dự trữ.</p>`,
      },
      {
        id: 'sci-hr', h: '9. Sinh lý và nhịp tim',
        body: `<p><b>Nhu cầu oxy</b> mỗi đoạn, theo tốc độ <i>v</i> (m/phút) của kế hoạch:</p>
        <div class="formula">VO2 = 3.5 + C<sub>trail</sub> · v · tải · kinh tế(t) / 20.1 &nbsp;ml/kg/phút</div>
        <p>20.1 J ứng với 1 ml O2; tải = (cơ thể + balo) / cơ thể. C<sub>trail</sub> là Minetti với hai hiệu chỉnh cho trail: sàn khi xuống dốc (phanh trên địa hình kỹ thuật vẫn tốn năng lượng: ${TERRAIN.smooth.floor} / ${TERRAIN.mixed.floor} / ${TERRAIN.technical.floor} × đường bằng) và hệ số địa hình (${TERRAIN.smooth.mult} / ${TERRAIN.mixed.mult} / ${TERRAIN.technical.mult}). Kinh tế chạy kém dần: +${ECON_DRIFT * 100}% sau ${DRIFT_MIN / 60} giờ (Zanini 2025: −5.8% sau 120 phút).</p>
        <div class="formula">%VO2R = (VO2 − 3.5) / (VO2max − 3.5) &nbsp;&nbsp; HR = HR<sub>nghỉ</sub> + (%VO2R + trôi) · (HR<sub>max</sub> − HR<sub>nghỉ</sub>)</div>
        <p>%HRR ≈ %VO2R (Swain & Leutholtz 1997). Khi vận động kéo dài, %HRR tăng nhanh hơn %VO2R (trôi tim, Wynne): mô hình cộng dần tới +${DRIFT_MAX * 100}% HRR sau ${DRIFT_MIN / 60} giờ.</p>
        <p><b>Ước tính khi thiếu dữ liệu</b>: HR max = 208 − 0.7 × tuổi (Tanaka 2001); VO2max từ thành tích gần đây theo VDOT của Daniels, hoặc 15.3 × HRmax / HRnghỉ (Uth 2004, thô).</p>
        <p><b>Mức giữ được</b> giảm theo độ dài cuộc đua: nhịp tim trung bình ở các giải trail 25 / 50 / 80 / 160 km là 164 / 150 / 138 / 119 bpm (2.5 / 6.3 / 11.6 / 25 giờ). <b>Ước tính theo thể lực</b> là thời gian T mà cường độ trung bình kế hoạch cần bằng đúng mức giữ được trong T giờ.</p>`,
        chart: 'sustain',
      },
      {
        id: 'sci-env', h: '10. Ánh sáng và thời tiết',
        body: `<p><b>Mặt trời</b>: phương trình NOAA tính bình minh, mặt trời mọc/lặn và hoàng hôn dân sự (mặt trời 6° dưới chân trời) cho toạ độ xuất phát và ngày đua; đoạn trước bình minh hoặc sau hoàng hôn cần đèn đầu. Múi giờ mặc định ước từ kinh độ (hoặc lấy từ Open-Meteo).</p>
        <p><b>Thời tiết</b>: Open-Meteo, lấy giờ dự kiến tới từng trạm. Trong 16 ngày tới: dự báo; ngày đã qua: số liệu ghi nhận; xa hơn: cùng ngày năm trước để tham khảo. Lời khuyên khi cảm giác ≥ 26 °C (nóng), ≤ 10 °C (lạnh), khả năng mưa ≥ 40%.</p>`,
      },
      {
        id: 'sci-raceday', h: '11. Ngày đua: tính lại khi đang chạy',
        body: `<p>Khi bạn nhập giờ thực tế tới một trạm, ứng dụng so sánh thời gian di chuyển thực tế với kế hoạch (không tính thời gian dừng):</p>
        <div class="formula">tỉ lệ = (thực tế − dừng trước đó) / (kế hoạch − dừng trước đó)</div>
        <p>Các chặng còn lại được nhân với tỉ lệ này (giả định bạn tiếp tục chậm/nhanh như hiện tại), cộng thời gian dừng đã lên kế hoạch, cho ra giờ tới mới, khoảng dư so với cut-off và giờ về đích.</p>`,
      },
      {
        id: 'sci-limits', h: '12. Giới hạn của mô hình',
        body: `<ul><li>Các công thức dựa trên trung bình quần thể, không phải đo trong phòng thí nghiệm của riêng bạn. HR max theo tuổi sai số khoảng ±10 bpm.</li><li>Độ cao GPS sai số; làm mượt và DEM giúp nhưng không loại bỏ hết.</li><li>Kỹ thuật địa hình chỉ được mô tả bằng một mức (dễ / trung bình / kỹ thuật) cho cả cung đường.</li><li>Nắng nóng, độ cao, giấc ngủ, chấn thương, xếp hàng ở đoạn hẹp chưa được mô hình hoá.</li><li>Kế hoạch là công cụ chuẩn bị, không phải lời tiên đoán: hãy điều chỉnh theo kinh nghiệm và cảm giác ngày đua.</li></ul>`,
      },
    ],
  },
  en: {
    title: 'The science behind the strategy',
    lead: 'How the app calculates and simulates a race strategy: from the GPX file to every 100 m section, its time, heart rate and advice. Every chart here is drawn from the model\'s own functions, so it always matches what the app computes.',
    toc: 'Contents', refs: 'Full reference list: README → References',
    xGrade: 'grade', yVsFlat: 'relative to flat', cMinetti: 'Minetti C(i) ÷ 3.6', cFactor: 'time factor (mixed trail)', cTrail: 'energy cost on trail',
    xCourse: 'course progress', yTime: 'time factor', cFlatDown: 'flat / downhill', cUphill: 'uphill',
    xHours: 'race duration (log scale)', yHrr: '% of HR reserve', cHold: 'intensity held',
    yStop: 'stop minutes', try: 'Try a grade', tryPace: 'at a 7:50/km flat pace',
    sections: [
      {
        id: 'sci-pipeline', h: '1. Pipeline: from data to strategy',
        body: `<ol class="flow"><li><b>GPX</b> → coordinates, elevation, aid stations (waypoints)</li><li><b>Elevation profile</b>: distance, an even 10 m grid, 60 m smoothing</li><li><b>Climbs</b>: turning points, merge, trim flat ends, rank</li><li><b>Plan</b>: 100 m sections → time by grade, fatigue and stops → solved for the target</li><li><b>Physiology</b> (optional): VO2 → % of reserve → heart rate, energy, fitness estimate</li><li><b>Advice & exports</b>: rules driven by the plan's numbers</li></ol>
        <p>Everything runs in the browser (and in the Node CLI); only DEM elevation and weather call Open-Meteo, when you press their buttons.</p>`,
      },
      {
        id: 'sci-course', h: '2. Course processing',
        body: `<p><b>Distance</b> between points uses the haversine formula (Earth radius 6,371,008.8 m). The profile is resampled onto an even <b>10 m</b> grid, then elevation gets a <b>60 m moving average</b> to remove GPS noise. Without it, noise creates fake "30–40%" ramps a few metres long and inflates total ascent.</p>
        <p><b>Finding climbs</b>: a top only counts once the profile has dropped at least 10 m below it (hysteresis), so small bumps never split a climb. Neighbouring climbs merge when the dip between them is ≤ 20% of the smaller climb. Flat ends (under 2%) are trimmed. A segment is kept with ≥ 50 m gain and ≥ 3% average.</p>
        <div class="formula">FIETS = H² / (10 · D) &nbsp;&nbsp;(H = gain m, D = length m)</div>
        <p>FIETS rewards <i>steepness</i> over <i>length</i>, so it ranks the "hardest climb". Cat 4 → HC categories follow Strava: length × average grade.</p>`,
      },
      {
        id: 'sci-energy', h: '3. Energy cost by grade (Minetti 2002)',
        body: `<p>Minetti et al. measured on an inclined treadmill the energy (J) to move 1 kg of body mass 1 m at each grade <i>i</i>:</p>
        <div class="formula">C(i) = 155.4 i⁵ − 30.4 i⁴ − 43.3 i³ + 46.3 i² + 19.5 i + 3.6 &nbsp;J/kg/m</div>
        <p>On the flat C = 3.6. The app assumes <b>even effort</b>: time per metre is proportional to energy cost, so the <b>time factor = C(i) / 3.6</b>. At 12% you need ~1.8× the flat time, at 18% ~2.3×, at 25% ~3.0×.</p>
        <p><b>Descents</b>: energetically you could run very fast, but on trails technique and safety set the limit. So the factor has a <b>floor</b> by terrain: smooth ${TECHNICALITY.smooth}, mixed ${TECHNICALITY.mixed}, technical ${TECHNICALITY.technical} (fastest descent ~${(1 / TECHNICALITY.smooth).toFixed(2)}× / ${(1 / TECHNICALITY.mixed).toFixed(2)}× / ${(1 / TECHNICALITY.technical).toFixed(2)}× flat speed).</p>`,
        chart: 'energy', tryIt: true,
      },
      {
        id: 'sci-modes', h: '4. Run or hike',
        body: `<p>On steep ground, power-hiking costs less energy than running at the same speed, and on the flat the most economical walking speed is about 1.5–1.6 m/s. The app picks the mode from both grade and planned speed:</p>
        <table class="sci-table"><tr><th>Condition</th><th>Mode</th></tr>
        <tr><td>grade &lt; ${MODES.mixed}%</td><td>run</td></tr>
        <tr><td>${MODES.mixed}–${MODES.hike}%, speed ≥ ${MODES.walkSpeed} m/s</td><td>run/hike</td></tr>
        <tr><td>≥ ${MODES.hike}%, or ${MODES.mixed}–${MODES.hike}% slower than ${MODES.walkSpeed} m/s (≈ ${fmtPace(1000 / MODES.walkSpeed)}/km)</td><td>power-hike (poles)</td></tr>
        <tr><td>downhill, and ≤ ${MODES.steepDown}%</td><td>descent / steep descent</td></tr></table>`,
      },
      {
        id: 'sci-fatigue', h: '5. Fatigue and split strategy',
        body: `<p>GPS data from mountain ultras show speed falling until about 70–90% of the race, then a small end-spurt; and uphill speed drops less than flat and downhill speed (Kerhervé 2015, 2016). The model:</p>
        <div class="formula">fatigue(x) = 1 + f · min(1, x / ${FATIGUE_PLATEAU}) · (uphill ? ${UPHILL_FATIGUE} : 1)</div>
        <p><i>x</i> is progress (0–1); <i>f</i> is the split strategy: +10% by default (slowing), 0 (even) or negative (negative split).</p>
        <p><b>Runner type</b>: the uphill premium (factor − 1) is multiplied by 1 ∓ ${CLIMB_EFFORT_STEP} (strong climber / conserve). The total stays on target; other sections absorb the difference.</p>`,
        chart: 'fatigue',
      },
      {
        id: 'sci-solve', h: '6. Solving for the target',
        body: `<p>The course is cut into 100 m sections that always break exactly at aid stations. Each has a <b>weight</b> = length (km) × grade factor × fatigue. Section time = weight × <i>p</i>, the flat-equivalent pace. Total time is linear in <i>p</i>, so a target has exactly one solution:</p>
        <div class="formula">p = (target − stops − locked legs − HR-capped sections) / Σ remaining weights</div>
        <p><b>Locked legs</b> keep the time you typed to the second; the other legs share what is left. <b>HR cap</b>: sections whose estimated HR would pass the cap get the time they take <i>at</i> the cap, then the solve repeats until stable. If nothing is left for the rest, the plan reports the cap as unreachable.</p>
        <p><b>km-effort</b> (ITRA) = km + D+/100, for comparing courses.</p>`,
      },
      {
        id: 'sci-stops', h: '7. Aid-station stops',
        body: `<p>A fixed stop at every station is unrealistic. Each station:</p>
        <div class="formula">stop = base(stop style, station type) × (1 + ${STOP_LATE} × progress)</div>
        <table class="sci-table"><tr><th>Stop style</th><th>water</th><th>aid</th><th>major</th></tr>
        ${Object.entries(STOP_PROFILES).map(([k, v]) => `<tr><td>${k}</td><td>${v.water}′</td><td>${v.aid}′</td><td>${v.major}′</td></tr>`).join('')}</table>
        <p>Bases follow coaching guidance (2–4 min at a medium station, 5–10 at a major one with a gear change). Later stops are longer: more eating, more fixing, slower decisions (+30% is an assumption).</p>`,
        chart: 'stops',
      },
      {
        id: 'sci-fuel', h: '8. Fuel and fluid',
        body: `<p>Defaults are 60 g carbs, 500 ml fluid and 400 mg sodium per moving hour; each leg gets what to carry to the next station. The ISSN suggests sodium above 575 mg per litre. 60–90 g carbs/h is the common recommendation, but many runners manage 20–60 g/h in practice, so train the gut on long runs first. With a runner profile the app estimates kcal burned and the share your carbs cover; the rest comes from fat and stored glycogen.</p>`,
      },
      {
        id: 'sci-hr', h: '9. Physiology and heart rate',
        body: `<p><b>Oxygen demand</b> of each section at the plan's speed <i>v</i> (m/min):</p>
        <div class="formula">VO2 = 3.5 + C<sub>trail</sub> · v · load · economy(t) / 20.1 &nbsp;ml/kg/min</div>
        <p>20.1 J per ml of O2; load = (body + pack) / body. C<sub>trail</sub> is Minetti with two trail corrections: a descent floor (braking on technical ground still costs energy: ${TERRAIN.smooth.floor} / ${TERRAIN.mixed.floor} / ${TERRAIN.technical.floor} × flat) and a terrain factor (${TERRAIN.smooth.mult} / ${TERRAIN.mixed.mult} / ${TERRAIN.technical.mult}). Running economy worsens: +${ECON_DRIFT * 100}% over ${DRIFT_MIN / 60} h (Zanini 2025: −5.8% after 120 min).</p>
        <div class="formula">%VO2R = (VO2 − 3.5) / (VO2max − 3.5) &nbsp;&nbsp; HR = HR<sub>rest</sub> + (%VO2R + drift) · (HR<sub>max</sub> − HR<sub>rest</sub>)</div>
        <p>%HRR ≈ %VO2R (Swain & Leutholtz 1997). In prolonged exercise %HRR rises faster than %VO2R (cardiac drift, Wynne): the model adds up to +${DRIFT_MAX * 100}% HRR over ${DRIFT_MIN / 60} h.</p>
        <p><b>Estimates when data is missing</b>: HRmax = 208 − 0.7 × age (Tanaka 2001); VO2max from a recent race by Daniels' VDOT, or 15.3 × HRmax / HRrest (Uth 2004, rough).</p>
        <p><b>What you can hold</b> falls with race length: mean HR in 25 / 50 / 80 / 160 km trail races was 164 / 150 / 138 / 119 bpm (2.5 / 6.3 / 11.6 / 25 h). The <b>fitness-based estimate</b> is the time T at which the plan's average intensity equals what runners hold for T hours.</p>`,
        chart: 'sustain',
      },
      {
        id: 'sci-env', h: '10. Daylight and weather',
        body: `<p><b>Sun</b>: NOAA equations give dawn, sunrise, sunset and civil dusk (sun 6° below the horizon) for the start coordinates and race date; sections before dawn or after dusk need a headlamp. The UTC offset is guessed from longitude (or taken from Open-Meteo).</p>
        <p><b>Weather</b>: Open-Meteo at each station's planned time. Within 16 days: forecast; past dates: recorded; further ahead: the same day last year as a guide. Advice fires at feels-like ≥ 26 °C (heat), ≤ 10 °C (cold), rain chance ≥ 40%.</p>`,
      },
      {
        id: 'sci-raceday', h: '11. Race day: re-projecting on the move',
        body: `<p>When you enter your actual arrival at a station, the app compares actual and planned moving time (stops excluded):</p>
        <div class="formula">ratio = (actual − earlier stops) / (planned − earlier stops)</div>
        <p>The remaining legs are scaled by this ratio (assuming you keep going as you are), planned stops are added back, and you get new arrival times, cut-off margins and the finish.</p>`,
      },
      {
        id: 'sci-limits', h: '12. Limits of the model',
        body: `<ul><li>The equations are population averages, not your own lab test. Age-predicted HRmax is off by about ±10 bpm.</li><li>GPS elevation is noisy; smoothing and DEM help but don't remove all of it.</li><li>Terrain technicality is one level (smooth / mixed / technical) for the whole course.</li><li>Heat, altitude, sleep, injuries and queues at single-track sections are not modelled.</li><li>The plan is a preparation tool, not a prediction: adjust it with experience and race-day feel.</li></ul>`,
      },
    ],
  },
};

// ---------------------------------------------------------------- render
export function renderScience(lang = 'vi') {
  const el = $('science');
  if (!el) return;
  const L = T[lang] || T.vi;
  const charts = { energy: chartEnergy, fatigue: chartFatigue, sustain: chartSustain, stops: chartStops };
  el.innerHTML = `
    <div class="sci-head">
      <h2>${L.title}</h2>
      <div class="sci-lang" role="group" aria-label="Language">
        <button type="button" data-lang="vi" class="${lang === 'vi' ? 'on' : ''}">VI</button><button type="button" data-lang="en" class="${lang === 'en' ? 'on' : ''}">EN</button>
      </div>
    </div>
    <p class="sci-lead">${L.lead}</p>
    <nav class="sci-toc"><b>${L.toc}:</b> ${L.sections.map(s => `<a href="#${s.id}">${s.h.replace(/^\d+\.\s*/, '')}</a>`).join(' · ')}</nav>
    ${L.sections.map((s, k) => `
      <details class="sci-sec" id="${s.id}"${k < 3 ? ' open' : ''}>
        <summary>${s.h}</summary>
        <div class="sci-body${s.chart ? ' with-chart' : ''}">
          <div class="sci-text">${s.body}</div>
          ${s.chart ? `<figure>${charts[s.chart](L)}</figure>` : ''}
        </div>
        ${s.tryIt ? `<div class="sci-try"><span class="sci-try-l">${L.try}</span><input type="range" id="sciGrade" min="-40" max="40" step="1" value="12" aria-label="${L.try}"><b id="sciGradeV"></b><span id="sciGradeOut"></span></div>` : ''}
      </details>`).join('')}
    <p class="hint">${L.refs}</p>`;
  el.querySelectorAll('.sci-lang button').forEach(b => b.addEventListener('click', () => renderScience(b.dataset.lang)));
  el.querySelectorAll('.sci-toc a').forEach(a => a.addEventListener('click', () => { const d = document.querySelector(a.getAttribute('href')); if (d) d.open = true; }));
  const slider = $('sciGrade');
  if (slider) {
    const upd = () => {
      const g = +slider.value, i = g / 100, f = gradeFactor(g, TECHNICALITY.mixed), flat = 470;
      const slow = 1000 / (flat * f) < MODES.walkSpeed;
      const mode = g >= MODES.hike || (g >= MODES.mixed && slow) ? (lang === 'en' ? 'power-hike' : 'đi bộ dốc') : g >= MODES.mixed ? (lang === 'en' ? 'run/hike' : 'chạy/đi bộ')
        : g <= MODES.steepDown ? (lang === 'en' ? 'steep descent' : 'xuống dốc gắt') : g < 0 ? (lang === 'en' ? 'descent' : 'chạy xuống') : (lang === 'en' ? 'run' : 'chạy');
      $('sciGradeV').textContent = `${g}%`;
      $('sciGradeOut').innerHTML = `C = <b>${minettiCost(i).toFixed(2)}</b> J/kg/m · ${lang === 'en' ? 'factor' : 'hệ số'} <b>${f.toFixed(2)}×</b>${f === TECHNICALITY.mixed && g < 0 ? (lang === 'en' ? ' (descent floor)' : ' (sàn xuống dốc)') : ''} · ${L.tryPace}: <b>${fmtPace(flat * f)}/km</b> · ${mode}`;
    };
    slider.addEventListener('input', upd); upd();
  }
}
