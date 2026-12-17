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
import { DURABILITY_GAIN, DESCENT_GAIN, VO2_GAIN_CAP } from '../core/improve.js';

const README = 'https://github.com/aihtn2708/gpx-climb-analyzer#readme';
const README_AT = (anchor) => 'https://github.com/aihtn2708/gpx-climb-analyzer' + anchor;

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
    title: 'Cơ sở khoa học của chiến thuật',
    lead: 'Phần này trình bày cách App tính toán và mô phỏng chiến thuật thi đấu: từ dữ liệu GPX tới từng đoạn 100 m, thời gian, nhịp tim và các khuyến nghị. Mọi biểu đồ được vẽ trực tiếp từ các hàm của mô hình, vì vậy luôn phản ánh đúng cách App tính.',
    toc: 'Mục lục', readme: 'Đọc README', more: 'Chi tiết kỹ thuật trong README',
    refs: 'Tài liệu đầy đủ (kiến trúc, thuật toán, công thức) có trong <a href="{README}" target="_blank" rel="noopener">README trên GitHub</a>, kèm <a href="{REFS}" target="_blank" rel="noopener">danh sách tài liệu tham khảo</a>.',
    xGrade: 'độ dốc', yVsFlat: 'so với đường bằng', cMinetti: 'Minetti C(i) ÷ 3.6', cFactor: 'hệ số thời gian (trail trung bình)', cTrail: 'tiêu hao năng lượng trên trail',
    xCourse: 'tỉ lệ cung đường đã đi', yTime: 'hệ số thời gian', cFlatDown: 'đường bằng / đổ dốc', cUphill: 'leo dốc',
    xHours: 'thời gian thi đấu (thang log)', yHrr: '% dự trữ nhịp tim', cHold: 'cường độ duy trì được',
    yStop: 'phút dừng', try: 'Thử thay đổi độ dốc', tryPace: 'với pace đường bằng 7:50/km',
    sections: [
      {
        id: 'sci-pipeline', h: '1. Quy trình: từ dữ liệu tới chiến thuật', more: '#pipeline-gpx--ranked-segments',
        body: `<ol class="flow"><li><b>Dữ liệu GPX</b>: toạ độ, độ cao và các CP do BTC đánh dấu.</li><li><b>Hồ sơ độ cao</b>: tính khoảng cách, chia lại thành lưới đều 10 m, làm mượt để loại nhiễu GPS.</li><li><b>Phân đoạn dốc</b>: xác định chân dốc và đỉnh dốc, gộp các dốc liền nhau, loại phần bằng ở hai đầu, xếp hạng theo độ khó.</li><li><b>Kế hoạch</b>: chia cung đường thành các đoạn 100 m; thời gian mỗi đoạn phụ thuộc độ dốc, mức mệt mỏi và thời gian dừng tại CP; sau đó giải để tổng thời gian đúng mục tiêu.</li><li><b>Sinh lý</b> (khi có hồ sơ VĐV): nhu cầu oxy của từng đoạn → % dự trữ → nhịp tim, năng lượng tiêu hao, thời gian phù hợp thể lực.</li><li><b>Khuyến nghị và xuất kế hoạch</b>: các quy tắc dựa trên số liệu của kế hoạch.</li></ol>
        <p>Mọi phép tính được thực hiện trên trình duyệt (và Node CLI). App chỉ tham khảo dữ liệu từ Internet khi bạn bấm lấy độ cao DEM hoặc thời tiết.</p>`,
      },
      {
        id: 'sci-course', h: '2. Xử lý cung đường', more: '#algorithms-step-by-step',
        body: `<p>Độ cao ghi bằng GPS thường có nhiễu: trên đoạn bằng, số liệu vẫn dao động vài mét. Nhiễu này tạo ra các đoạn dốc 30–40% giả chỉ dài vài mét và làm tăng tổng độ cao leo. Vì vậy, App tính khoảng cách bằng công thức haversine (bán kính Trái Đất 6&nbsp;371&nbsp;008.8&nbsp;m), chia lại hồ sơ thành lưới đều <b>10 m</b>, rồi làm mượt độ cao bằng trung bình trượt <b>60 m</b>.</p>
        <p><b>Xác định đoạn dốc.</b> Một đỉnh chỉ được ghi nhận khi hồ sơ đã giảm ít nhất 10 m sau đỉnh đó (cơ chế trễ, <i>hysteresis</i>), nhờ vậy các gò nhỏ không chia cắt một con dốc. Hai dốc liền nhau được gộp nếu phần võng giữa chúng không vượt quá 20% độ cao leo của dốc nhỏ hơn. Phần bằng (dưới 2%) ở chân và đỉnh được cắt bỏ. Một đoạn được giữ lại khi độ cao leo từ 50 m và độ dốc trung bình từ 3%.</p>
        <div class="formula">FIETS = H² / (10 · D) &nbsp;&nbsp;(H = độ cao leo, m; D = chiều dài, m)</div>
        <p>Chỉ số FIETS đánh giá cao độ <i>gắt</i> hơn độ <i>dài</i>: leo 300 m trong 2 km được xếp khó hơn leo 300 m trong 5 km. App dùng chỉ số này để chọn "đoạn gắt nhất". Hạng Cat 4 → HC được tính theo cách của Strava: chiều dài × độ dốc trung bình.</p>`,
      },
      {
        id: 'sci-energy', h: '3. Dốc "bào" bao nhiêu sức? (Minetti 2002)', more: '#model-and-outputs',
        body: `<p>Minetti và cộng sự đo năng lượng tiêu hao của người chạy trên máy chạy nghiêng ở nhiều độ dốc khác nhau. Kết quả là hàm chi phí năng lượng (J) để di chuyển 1 kg khối lượng cơ thể trên 1 m ở độ dốc <i>i</i>:</p>
        <div class="formula">C(i) = 155.4 i⁵ − 30.4 i⁴ − 43.3 i³ + 46.3 i² + 19.5 i + 3.6 &nbsp;J/kg/m</div>
        <p>Trên đường bằng, C = 3.6. Mô hình giả định VĐV <b>duy trì nỗ lực đều thay vì pace đều</b>, phù hợp với nguyên tắc "lên dốc chậm, xuống dốc nhanh". Khi đó thời gian trên mỗi mét tỉ lệ với chi phí năng lượng: <b>hệ số thời gian = C(i) / 3.6</b>. Ở độ dốc 12%, thời gian cần thiết khoảng 1.8 lần so với đường bằng; 18% khoảng 2.3 lần; 25% khoảng 3.0 lần.</p>
        <p><b>Đổ dốc.</b> Về mặt năng lượng, VĐV có thể xuống dốc rất nhanh; trên đường mòn, giới hạn thực tế là kỹ thuật và an toàn. Do đó hệ số thời gian có giá trị tối thiểu theo loại địa hình: dễ ${TECHNICALITY.smooth}, trung bình ${TECHNICALITY.mixed}, kỹ thuật ${TECHNICALITY.technical}, tương ứng tốc độ xuống dốc tối đa khoảng ${(1 / TECHNICALITY.smooth).toFixed(2)} / ${(1 / TECHNICALITY.mixed).toFixed(2)} / ${(1 / TECHNICALITY.technical).toFixed(2)} lần tốc độ trên đường bằng.</p>`,
        chart: 'energy', tryIt: true,
      },
      {
        id: 'sci-modes', h: '4. Chạy hay đi bộ dốc', more: '#model-and-outputs',
        body: `<p>Ở độ dốc lớn, đi bộ nhanh (power hike) tiêu hao ít năng lượng hơn chạy ở cùng tốc độ. Trên đường bằng, tốc độ đi bộ kinh tế nhất vào khoảng 1.5–1.6 m/s; chạy chậm hơn mức này (≈ ${fmtPace(1000 / MODES.walkSpeed)}/km) kém hiệu quả hơn đi bộ nhanh. App xác định cách di chuyển theo cả độ dốc và tốc độ trong kế hoạch:</p>
        <table class="sci-table"><tr><th>Điều kiện</th><th>Cách di chuyển</th></tr>
        <tr><td>độ dốc dưới ${MODES.mixed}%</td><td>chạy</td></tr>
        <tr><td>${MODES.mixed}–${MODES.hike}%, tốc độ từ ${MODES.walkSpeed} m/s</td><td>chạy xen đi bộ</td></tr>
        <tr><td>từ ${MODES.hike}%, hoặc ${MODES.mixed}–${MODES.hike}% với tốc độ dưới ${MODES.walkSpeed} m/s</td><td>đi bộ dốc có gậy (power hike)</td></tr>
        <tr><td>đổ dốc; từ ${MODES.steepDown}% trở xuống</td><td>chạy xuống / xuống dốc gắt</td></tr></table>`,
      },
      {
        id: 'sci-fatigue', h: '5. Mệt mỏi và chiến lược phân phối tốc độ', more: '#model-and-outputs',
        body: `<p>Dữ liệu GPS từ các giải ultra địa hình (Kerhervé 2015, 2016) cho thấy tốc độ giảm dần tới khoảng 70–90% cung đường, sau đó tăng nhẹ ở đoạn cuối. Mức giảm tốc độ khi leo dốc nhỏ hơn so với đường bằng và đổ dốc. Mô hình:</p>
        <div class="formula">mệt(x) = 1 + f · min(1, x / ${FATIGUE_PLATEAU}) · (leo dốc ? ${UPHILL_FATIGUE} : 1)</div>
        <p><i>x</i> là tỉ lệ cung đường đã đi (0–1); <i>f</i> là chiến lược phân phối tốc độ: mặc định +10% (chậm dần), 0 (đều), hoặc giá trị âm (negative split, nửa sau nhanh hơn).</p>
        <p><b>Kiểu VĐV.</b> Phần thời gian tăng thêm khi leo dốc (hệ số − 1) được nhân với 1 − ${CLIMB_EFFORT_STEP} với VĐV leo dốc tốt, hoặc 1 + ${CLIMB_EFFORT_STEP} với VĐV muốn tiết kiệm sức trên dốc. Tổng thời gian vẫn đúng mục tiêu; các đoạn còn lại được điều chỉnh tương ứng.</p>`,
        chart: 'fatigue',
      },
      {
        id: 'sci-solve', h: '6. Giải bài toán thời gian', more: '#model-and-outputs',
        body: `<p>Cung đường được chia thành các đoạn 100 m, luôn ngắt đúng tại CP. Mỗi đoạn có <b>trọng số</b> = chiều dài (km) × hệ số dốc × hệ số mệt, có thể hiểu là số km đường bằng tương đương. Thời gian của đoạn = trọng số × <i>p</i>, với <i>p</i> là pace quy đổi đường bằng. Vì tổng thời gian tuyến tính theo <i>p</i>, mỗi mục tiêu có đúng một nghiệm:</p>
        <div class="formula">p = (mục tiêu − thời gian dừng − chặng đã khoá − đoạn giới hạn HR) / Σ trọng số còn lại</div>
        <p><b>Khoá chặng.</b> Chặng có thời gian do VĐV nhập được giữ nguyên chính xác tới từng giây; thời gian còn lại được phân bổ cho các chặng khác. <b>Giới hạn nhịp tim.</b> Đoạn có nhịp tim ước tính vượt giới hạn được gán thời gian tương ứng với tốc độ tại giới hạn; bài toán được giải lại cho tới khi ổn định. Nếu không còn đủ thời gian cho các đoạn còn lại, App thông báo mục tiêu không khả thi với giới hạn này.</p>
        <p><b>km-effort</b> (ITRA) = km + D+/100, dùng để so sánh độ khó giữa các cung đường. Ví dụ Prenn 52 km, +2&nbsp;318&nbsp;m tương đương khoảng 75 km-effort.</p>`,
      },
      {
        id: 'sci-stops', h: '7. Thời gian dừng tại CP', more: '#model-and-outputs',
        body: `<p>Thời gian dừng cố định ở mọi CP không phản ánh thực tế: trạm nước, trạm tiếp tế và trạm lớn có drop bag đòi hỏi thời gian rất khác nhau, và mỗi VĐV cũng có cách dừng khác nhau. Mô hình:</p>
        <div class="formula">dừng = mức cơ bản (kiểu dừng, loại trạm) × (1 + ${STOP_LATE} × tỉ lệ cung đường đã đi)</div>
        <table class="sci-table"><tr><th>Kiểu dừng</th><th>trạm nước</th><th>tiếp tế</th><th>trạm lớn</th></tr>
        ${Object.entries(STOP_PROFILES).map(([k, v]) => `<tr><td>${{ racer: 'thi đấu thành tích', typical: 'phổ biến', relaxed: 'thong thả' }[k] || k}</td><td>${v.water}′</td><td>${v.aid}′</td><td>${v.major}′</td></tr>`).join('')}</table>
        <p>Các mức cơ bản dựa theo hướng dẫn huấn luyện: 2–4 phút tại trạm tiếp tế vừa, 5–10 phút tại trạm lớn có thay trang phục. Thời gian dừng tăng dần về cuối (+30%, giả định của mô hình) do nhu cầu ăn uống, xử lý chấn thương nhỏ và tốc độ ra quyết định giảm. Mỗi phút dừng thêm tại mỗi CP làm thời gian về đích tăng thêm bấy nhiêu phút nhân với số CP.</p>`,
        chart: 'stops',
      },
      {
        id: 'sci-fuel', h: '8. Dinh dưỡng và nước', more: '#model-and-outputs',
        body: `<p>Giá trị mặc định cho mỗi giờ di chuyển: 60 g carbohydrate, 500 ml nước và 400 mg natri. Với mỗi chặng, App tính lượng cần mang theo tới CP kế tiếp. ISSN khuyến nghị nồng độ natri trên 575 mg mỗi lít dịch.</p>
        <p>Mức 60–90 g carbohydrate/giờ thường được khuyến nghị, nhưng quan sát thực tế cho thấy nhiều VĐV chỉ hấp thu được 20–60 g/giờ. Vì vậy cần luyện tập hệ tiêu hoá trong các buổi chạy dài trước khi áp dụng mức cao. Khi có cân nặng, App ước tính tổng năng lượng tiêu hao (kcal) và tỉ lệ được bù bằng carbohydrate; phần còn lại cơ thể lấy từ mỡ và glycogen dự trữ.</p>`,
      },
      {
        id: 'sci-hr', h: '9. Sinh lý và nhịp tim', more: '#heart-rate-and-runner-physiology',
        body: `<p>Phần này chỉ áp dụng khi có hồ sơ VĐV. <b>Nhu cầu oxy</b> của mỗi đoạn ở tốc độ kế hoạch <i>v</i> (m/phút):</p>
        <div class="formula">VO2 = 3.5 + C<sub>trail</sub> · v · tải · hiệu quả(t) / 20.1 &nbsp;ml/kg/phút</div>
        <p>20.1 J tương ứng 1 ml O2; tải = (cân nặng + balo) / cân nặng. C<sub>trail</sub> là hàm Minetti với hai hiệu chỉnh cho đường mòn: giá trị tối thiểu khi đổ dốc (hãm tốc trên địa hình kỹ thuật vẫn tiêu hao năng lượng: ${TERRAIN.smooth.floor} / ${TERRAIN.mixed.floor} / ${TERRAIN.technical.floor} lần đường bằng) và hệ số địa hình (${TERRAIN.smooth.mult} / ${TERRAIN.mixed.mult} / ${TERRAIN.technical.mult}). Hiệu quả chạy (running economy) giảm dần: +${ECON_DRIFT * 100}% chi phí sau ${DRIFT_MIN / 60} giờ (Zanini 2025 ghi nhận mức suy giảm 5.8% sau 120 phút).</p>
        <div class="formula">%VO2R = (VO2 − 3.5) / (VO2max − 3.5) &nbsp;&nbsp; HR = HR<sub>nghỉ</sub> + (%VO2R + trôi) · (HR<sub>max</sub> − HR<sub>nghỉ</sub>)</div>
        <p>Phần trăm dự trữ nhịp tim (%HRR) tương đương phần trăm dự trữ oxy (%VO2R) (Swain & Leutholtz 1997). Khi vận động kéo dài, %HRR tăng nhanh hơn %VO2R (hiện tượng trôi tim, Wynne); mô hình cộng dần tới +${DRIFT_MAX * 100}% HRR sau ${DRIFT_MIN / 60} giờ.</p>
        <p><b>Thành tích tham khảo.</b> Một giải gần đây chạy hết sức, nhập theo cấu trúc cố định: loại giải, cự ly, D+ (với trail) và thời gian. Thời gian được đọc theo cự ly: "48:00" của 10 km là 48 phút, "1:50" của half marathon là 1 giờ 50 phút; dạng h:mm:ss luôn rõ nghĩa. Kết quả có pace không hợp lý (đường nhựa ngoài 2:30–15:00/km, trail ngoài 3:00–40:00/km) hoặc VO2max ngoài 20–85 bị loại và được báo ngay. <b>Đường nhựa</b>: VO2max theo VDOT của Daniels. <b>Trail</b>: App dựng một cung đường mô phỏng cùng cự ly và D+ (các con dốc khoảng 400 m, CP mỗi 10 km) rồi tìm VO2max sao cho thời gian dự kiến trên đó bằng thời gian thi đấu. Nhờ vậy thành tích trail được dùng đúng theo cách mô hình mô phỏng.</p>
        <p><b>Ước tính khi thiếu dữ liệu.</b> HR max = 208 − 0.7 × tuổi (Tanaka 2001), hoặc 206 − 0.88 × tuổi với nữ (Gulati 2010). VO2max ước từ 15.3 × HRmax / HRnghỉ (Uth 2004) chỉ dùng cho nhịp tim, không dùng để gợi ý thời gian vì độ chính xác thấp.</p>
        <p><b>Cường độ duy trì được</b> giảm theo thời gian thi đấu: nhịp tim trung bình tại các giải trail 25 / 50 / 80 / 160 km lần lượt là 164 / 150 / 138 / 119 bpm (2.5 / 6.3 / 11.6 / 25 giờ). <b>Thời gian phù hợp thể lực</b> là giá trị T mà tại đó cường độ trung bình kế hoạch yêu cầu bằng cường độ duy trì được trong T giờ.</p>`,
        chart: 'sustain',
      },
      {
        id: 'sci-env', h: '10. Ánh sáng và thời tiết', more: '#compared-with-coros-pace-strategy',
        body: `<p><b>Thời gian mặt trời.</b> Các phương trình của NOAA cho phép tính thời điểm bình minh, mặt trời mọc, mặt trời lặn và hoàng hôn dân sự (mặt trời ở 6° dưới đường chân trời) theo toạ độ xuất phát và ngày thi đấu. Các đoạn trước bình minh hoặc sau hoàng hôn cần đèn đầu; thông tin này được ghi trên thẻ bỏ túi. Múi giờ mặc định được ước tính từ kinh độ (Việt Nam: UTC+7).</p>
        <p><b>Thời tiết.</b> Dữ liệu Open-Meteo tại thời điểm dự kiến tới mỗi CP. Trong vòng 16 ngày: số liệu dự báo; ngày đã qua: số liệu ghi nhận; xa hơn: cùng ngày năm trước để tham khảo. Khuyến nghị được đưa ra khi nhiệt độ cảm nhận từ 26 °C (nóng), từ 10 °C trở xuống (lạnh), hoặc xác suất mưa từ 40%.</p>`,
      },
      {
        id: 'sci-raceday', h: '11. Ngày thi đấu: tính lại theo thực tế', more: '#compared-with-coros-pace-strategy',
        body: `<p>Khi VĐV nhập thời điểm thực tế tới một CP, App so sánh thời gian di chuyển thực tế với kế hoạch (không tính thời gian dừng):</p>
        <div class="formula">tỉ lệ = (thực tế − thời gian dừng trước đó) / (kế hoạch − thời gian dừng trước đó)</div>
        <p>Các chặng còn lại được nhân với tỉ lệ này (giả định VĐV duy trì xu hướng hiện tại), cộng thời gian dừng đã lên kế hoạch, cho ra thời điểm tới mới, khoảng dư so với COT và thời gian về đích dự kiến.</p>`,
      },
      {
        id: 'sci-improve', h: '12. Thời gian gợi ý và kế hoạch cải thiện', more: '#recommended-finish-time-and-improvement-plan',
        body: `<p><b>Thời gian gợi ý</b> được tính trước khi đặt mục tiêu: đó là thời gian T mà cường độ trung bình kế hoạch yêu cầu bằng cường độ duy trì được trong T giờ (mục 9). Khoảng dao động tương ứng với cường độ duy trì được ±3% dự trữ nhịp tim. Nếu chưa nhập mục tiêu, App dùng thời gian gợi ý (làm tròn lên 5 phút).</p>
        <p><b>Giới tính</b> chỉ ảnh hưởng tới HR max ước tính theo tuổi: nữ dùng công thức Gulati (2010) HR max = 206 − 0.88 × tuổi, nam và không nêu dùng Tanaka. Giới tính không làm thay đổi thời gian gợi ý, vì VO2max hoặc thành tích đã phản ánh thể lực. <b>Chiều cao</b> không được dùng: chi phí năng lượng được tính trên mỗi kg khối lượng cơ thể.</p>
        <p><b>Kế hoạch cải thiện</b> xuất hiện khi mục tiêu nhanh hơn thời gian gợi ý từ 2%. Các yếu tố được áp dụng lần lượt, mỗi bước tính lại bằng cùng mô hình:</p>
        <ol><li>Dừng CP theo kiểu thi đấu thành tích.</li><li>Balo nhẹ hơn 1 kg (không dưới 1.5 kg).</li><li>Sức bền dài: duy trì thêm ${DURABILITY_GAIN * 100}% dự trữ nhịp tim (giả định).</li><li>Kỹ thuật đổ dốc: giá trị tối thiểu của hệ số thời gian khi đổ dốc giảm ${DESCENT_GAIN} (nhanh hơn khoảng 6%). Đổ dốc bị giới hạn bởi kỹ thuật chứ không phải năng lượng, nên phần này được tính trực tiếp: thời gian tiết kiệm trên các đoạn đổ dốc với cùng pace ở các đoạn khác.</li><li>Thể lực hiếu khí: mức VO2max cần thiết cho phần chênh lệch còn lại, giải bằng phương pháp chia đôi.</li></ol>
        <div class="formula">tăng VO2max có thể đạt ≈ tốc độ(VO2max hiện tại) × (số tuần − tuần giảm tải) / 4, tối đa ${VO2_GAIN_CAP * 100}%</div>
        <p>Tốc độ tăng mỗi 4 tuần là giả định của mô hình: 3% (VO2max dưới 40), 2% (40–50), 1% (50–60), 0.3% (từ 60). Người mới tập cải thiện nhanh hơn; VĐV đã tập luyện nhiều năm có thể chỉ tăng khoảng 1% mỗi năm. Nếu mức tăng cần thiết vượt mức có thể đạt, App đưa ra <b>mục tiêu thực tế</b>: thời gian dự kiến sau khi áp dụng các yếu tố và mức tăng VO2max có thể đạt.</p>
        <p><b>Kế hoạch tập luyện</b> gồm bốn giai đoạn: nền tảng (~40%), phát triển (~35%), chuyên biệt (phần còn lại) và giảm tải. Khối lượng leo mỗi tuần khoảng 0.6 / 0.9 / 1.2 lần tổng leo của cung đường; chạy dài khoảng 30 / 45 / 60% thời gian mục tiêu (tối đa 2.5 / 4 / 6 giờ). Đây là quy tắc kinh nghiệm. Giai đoạn giảm tải theo phân tích tổng hợp của Bosquet (2007): khoảng 2 tuần, giảm khối lượng 41–60%, giữ cường độ.</p>`,
      },
      {
        id: 'sci-limits', h: '13. Giới hạn của mô hình',
        body: `<ul><li>Các công thức dựa trên số liệu trung bình của quần thể, không thay thế được kết quả đo riêng của từng VĐV. HR max ước tính theo tuổi có sai số khoảng ±10 bpm; nên nhập HR max đo được nếu có.</li><li>Độ cao GPS luôn có sai số; làm mượt và DEM giảm được nhưng không loại bỏ hoàn toàn.</li><li>Độ khó kỹ thuật chỉ được mô tả bằng một mức (dễ / trung bình / kỹ thuật) cho toàn bộ cung đường.</li><li>Nắng nóng, độ cao, thiếu ngủ, chấn thương và ùn tắc tại đoạn single track chưa được mô hình hoá.</li><li>Kế hoạch là công cụ chuẩn bị, không phải dự đoán chắc chắn; cần điều chỉnh theo kinh nghiệm và cảm nhận trong ngày thi đấu.</li></ul>`,
      },
    ],
  },
  en: {
    title: 'The science behind the strategy',
    lead: 'How the app calculates and simulates a race strategy: from the GPX file to every 100 m section, its time, heart rate and advice. Every chart here is drawn from the model\'s own functions, so it always matches what the app computes.',
    toc: 'Contents', readme: 'Read the README', more: 'Technical details in the README',
    refs: 'Want more depth? The full documentation (architecture, algorithms, formulas) is in the <a href="{README}" target="_blank" rel="noopener">README on GitHub</a>, with the <a href="{REFS}" target="_blank" rel="noopener">reference list</a>.',
    xGrade: 'grade', yVsFlat: 'relative to flat', cMinetti: 'Minetti C(i) ÷ 3.6', cFactor: 'time factor (mixed trail)', cTrail: 'energy cost on trail',
    xCourse: 'course progress', yTime: 'time factor', cFlatDown: 'flat / downhill', cUphill: 'uphill',
    xHours: 'race duration (log scale)', yHrr: '% of HR reserve', cHold: 'intensity held',
    yStop: 'stop minutes', try: 'Try a grade', tryPace: 'at a 7:50/km flat pace',
    sections: [
      {
        id: 'sci-pipeline', h: '1. Pipeline: from data to strategy', more: '#pipeline-gpx--ranked-segments',
        body: `<ol class="flow"><li><b>GPX</b> → coordinates, elevation, aid stations (waypoints)</li><li><b>Elevation profile</b>: distance, an even 10 m grid, 60 m smoothing</li><li><b>Climbs</b>: turning points, merge, trim flat ends, rank</li><li><b>Plan</b>: 100 m sections → time by grade, fatigue and stops → solved for the target</li><li><b>Physiology</b> (optional): VO2 → % of reserve → heart rate, energy, fitness estimate</li><li><b>Advice & exports</b>: rules driven by the plan's numbers</li></ol>
        <p>Everything runs in the browser (and in the Node CLI); only DEM elevation and weather call Open-Meteo, when you press their buttons.</p>`,
      },
      {
        id: 'sci-course', h: '2. Course processing', more: '#algorithms-step-by-step',
        body: `<p><b>Distance</b> between points uses the haversine formula (Earth radius 6,371,008.8 m). The profile is resampled onto an even <b>10 m</b> grid, then elevation gets a <b>60 m moving average</b> to remove GPS noise. Without it, noise creates fake "30–40%" ramps a few metres long and inflates total ascent.</p>
        <p><b>Finding climbs</b>: a top only counts once the profile has dropped at least 10 m below it (hysteresis), so small bumps never split a climb. Neighbouring climbs merge when the dip between them is ≤ 20% of the smaller climb. Flat ends (under 2%) are trimmed. A segment is kept with ≥ 50 m gain and ≥ 3% average.</p>
        <div class="formula">FIETS = H² / (10 · D) &nbsp;&nbsp;(H = gain m, D = length m)</div>
        <p>FIETS rewards <i>steepness</i> over <i>length</i>, so it ranks the "hardest climb". Cat 4 → HC categories follow Strava: length × average grade.</p>`,
      },
      {
        id: 'sci-energy', h: '3. Energy cost by grade (Minetti 2002)', more: '#model-and-outputs',
        body: `<p>Minetti et al. measured on an inclined treadmill the energy (J) to move 1 kg of body mass 1 m at each grade <i>i</i>:</p>
        <div class="formula">C(i) = 155.4 i⁵ − 30.4 i⁴ − 43.3 i³ + 46.3 i² + 19.5 i + 3.6 &nbsp;J/kg/m</div>
        <p>On the flat C = 3.6. The app assumes <b>even effort</b>: time per metre is proportional to energy cost, so the <b>time factor = C(i) / 3.6</b>. At 12% you need ~1.8× the flat time, at 18% ~2.3×, at 25% ~3.0×.</p>
        <p><b>Descents</b>: energetically you could run very fast, but on trails technique and safety set the limit. So the factor has a <b>floor</b> by terrain: smooth ${TECHNICALITY.smooth}, mixed ${TECHNICALITY.mixed}, technical ${TECHNICALITY.technical} (fastest descent ~${(1 / TECHNICALITY.smooth).toFixed(2)}× / ${(1 / TECHNICALITY.mixed).toFixed(2)}× / ${(1 / TECHNICALITY.technical).toFixed(2)}× flat speed).</p>`,
        chart: 'energy', tryIt: true,
      },
      {
        id: 'sci-modes', h: '4. Run or hike', more: '#model-and-outputs',
        body: `<p>On steep ground, power-hiking costs less energy than running at the same speed, and on the flat the most economical walking speed is about 1.5–1.6 m/s. The app picks the mode from both grade and planned speed:</p>
        <table class="sci-table"><tr><th>Condition</th><th>Mode</th></tr>
        <tr><td>grade &lt; ${MODES.mixed}%</td><td>run</td></tr>
        <tr><td>${MODES.mixed}–${MODES.hike}%, speed ≥ ${MODES.walkSpeed} m/s</td><td>run/hike</td></tr>
        <tr><td>≥ ${MODES.hike}%, or ${MODES.mixed}–${MODES.hike}% slower than ${MODES.walkSpeed} m/s (≈ ${fmtPace(1000 / MODES.walkSpeed)}/km)</td><td>power-hike (poles)</td></tr>
        <tr><td>downhill, and ≤ ${MODES.steepDown}%</td><td>descent / steep descent</td></tr></table>`,
      },
      {
        id: 'sci-fatigue', h: '5. Fatigue and split strategy', more: '#model-and-outputs',
        body: `<p>GPS data from mountain ultras show speed falling until about 70–90% of the race, then a small end-spurt; and uphill speed drops less than flat and downhill speed (Kerhervé 2015, 2016). The model:</p>
        <div class="formula">fatigue(x) = 1 + f · min(1, x / ${FATIGUE_PLATEAU}) · (uphill ? ${UPHILL_FATIGUE} : 1)</div>
        <p><i>x</i> is progress (0–1); <i>f</i> is the split strategy: +10% by default (slowing), 0 (even) or negative (negative split).</p>
        <p><b>Runner type</b>: the uphill premium (factor − 1) is multiplied by 1 ∓ ${CLIMB_EFFORT_STEP} (strong climber / conserve). The total stays on target; other sections absorb the difference.</p>`,
        chart: 'fatigue',
      },
      {
        id: 'sci-solve', h: '6. Solving for the target', more: '#model-and-outputs',
        body: `<p>The course is cut into 100 m sections that always break exactly at aid stations. Each has a <b>weight</b> = length (km) × grade factor × fatigue. Section time = weight × <i>p</i>, the flat-equivalent pace. Total time is linear in <i>p</i>, so a target has exactly one solution:</p>
        <div class="formula">p = (target − stops − locked legs − HR-capped sections) / Σ remaining weights</div>
        <p><b>Locked legs</b> keep the time you typed to the second; the other legs share what is left. <b>HR cap</b>: sections whose estimated HR would pass the cap get the time they take <i>at</i> the cap, then the solve repeats until stable. If nothing is left for the rest, the plan reports the cap as unreachable.</p>
        <p><b>km-effort</b> (ITRA) = km + D+/100, for comparing courses.</p>`,
      },
      {
        id: 'sci-stops', h: '7. Aid-station stops', more: '#model-and-outputs',
        body: `<p>A fixed stop at every station is unrealistic. Each station:</p>
        <div class="formula">stop = base(stop style, station type) × (1 + ${STOP_LATE} × progress)</div>
        <table class="sci-table"><tr><th>Stop style</th><th>water</th><th>aid</th><th>major</th></tr>
        ${Object.entries(STOP_PROFILES).map(([k, v]) => `<tr><td>${k}</td><td>${v.water}′</td><td>${v.aid}′</td><td>${v.major}′</td></tr>`).join('')}</table>
        <p>Bases follow coaching guidance (2–4 min at a medium station, 5–10 at a major one with a gear change). Later stops are longer: more eating, more fixing, slower decisions (+30% is an assumption).</p>`,
        chart: 'stops',
      },
      {
        id: 'sci-fuel', h: '8. Fuel and fluid', more: '#model-and-outputs',
        body: `<p>Defaults are 60 g carbs, 500 ml fluid and 400 mg sodium per moving hour; each leg gets what to carry to the next station. The ISSN suggests sodium above 575 mg per litre. 60–90 g carbs/h is the common recommendation, but many runners manage 20–60 g/h in practice, so train the gut on long runs first. With a runner profile the app estimates kcal burned and the share your carbs cover; the rest comes from fat and stored glycogen.</p>`,
      },
      {
        id: 'sci-hr', h: '9. Physiology and heart rate', more: '#heart-rate-and-runner-physiology',
        body: `<p><b>Oxygen demand</b> of each section at the plan's speed <i>v</i> (m/min):</p>
        <div class="formula">VO2 = 3.5 + C<sub>trail</sub> · v · load · economy(t) / 20.1 &nbsp;ml/kg/min</div>
        <p>20.1 J per ml of O2; load = (body + pack) / body. C<sub>trail</sub> is Minetti with two trail corrections: a descent floor (braking on technical ground still costs energy: ${TERRAIN.smooth.floor} / ${TERRAIN.mixed.floor} / ${TERRAIN.technical.floor} × flat) and a terrain factor (${TERRAIN.smooth.mult} / ${TERRAIN.mixed.mult} / ${TERRAIN.technical.mult}). Running economy worsens: +${ECON_DRIFT * 100}% over ${DRIFT_MIN / 60} h (Zanini 2025: −5.8% after 120 min).</p>
        <div class="formula">%VO2R = (VO2 − 3.5) / (VO2max − 3.5) &nbsp;&nbsp; HR = HR<sub>rest</sub> + (%VO2R + drift) · (HR<sub>max</sub> − HR<sub>rest</sub>)</div>
        <p>%HRR ≈ %VO2R (Swain & Leutholtz 1997). In prolonged exercise %HRR rises faster than %VO2R (cardiac drift, Wynne): the model adds up to +${DRIFT_MAX * 100}% HRR over ${DRIFT_MIN / 60} h.</p>
        <p><b>Reference race.</b> One recent all-out race, entered in a fixed structure: race type, distance, D+ (for trail) and time. The time is read by distance: "48:00" for a 10 km is 48 minutes, "1:50" for a half is 1 h 50; h:mm:ss is never ambiguous. Results with an unrealistic pace (road outside 2:30–15:00/km, trail outside 3:00–40:00/km) or a VO2max outside 20–85 are rejected and flagged straight away. <b>Road</b>: VO2max by Daniels' VDOT. <b>Trail</b>: the app builds a synthetic course of the same distance and D+ (climbs of about 400 m, a CP every 10 km) and solves the VO2max at which the predicted time on it equals the race time, so a trail result is used exactly as the model simulates.</p>
        <p><b>Estimates when data is missing</b>: HRmax = 208 − 0.7 × age (Tanaka 2001), or 206 − 0.88 × age for women (Gulati 2010). A VO2max from 15.3 × HRmax / HRrest (Uth 2004) is used only for heart rate, never for the recommended time, because it is rough.</p>
        <p><b>What you can hold</b> falls with race length: mean HR in 25 / 50 / 80 / 160 km trail races was 164 / 150 / 138 / 119 bpm (2.5 / 6.3 / 11.6 / 25 h). The <b>fitness-based estimate</b> is the time T at which the plan's average intensity equals what runners hold for T hours.</p>`,
        chart: 'sustain',
      },
      {
        id: 'sci-env', h: '10. Daylight and weather', more: '#compared-with-coros-pace-strategy',
        body: `<p><b>Sun</b>: NOAA equations give dawn, sunrise, sunset and civil dusk (sun 6° below the horizon) for the start coordinates and race date; sections before dawn or after dusk need a headlamp. The UTC offset is guessed from longitude (or taken from Open-Meteo).</p>
        <p><b>Weather</b>: Open-Meteo at each station's planned time. Within 16 days: forecast; past dates: recorded; further ahead: the same day last year as a guide. Advice fires at feels-like ≥ 26 °C (heat), ≤ 10 °C (cold), rain chance ≥ 40%.</p>`,
      },
      {
        id: 'sci-raceday', h: '11. Race day: re-projecting on the move', more: '#compared-with-coros-pace-strategy',
        body: `<p>When you enter your actual arrival at a station, the app compares actual and planned moving time (stops excluded):</p>
        <div class="formula">ratio = (actual − earlier stops) / (planned − earlier stops)</div>
        <p>The remaining legs are scaled by this ratio (assuming you keep going as you are), planned stops are added back, and you get new arrival times, cut-off margins and the finish.</p>`,
      },
      {
        id: 'sci-improve', h: '12. Recommended time and improvement plan', more: '#recommended-finish-time-and-improvement-plan',
        body: `<p>The <b>recommended time</b> comes before the target: the time T at which the plan's average intensity equals what runners hold for T hours (part 9). The range shifts what runners hold by ±3% of HR reserve. With no target typed, the app uses the recommendation (rounded up to 5 min).</p>
        <p><b>Sex</b> only changes the age-based HRmax: women use Gulati (2010), HRmax = 206 − 0.88 × age; men and unspecified use Tanaka. It does not change the recommended time, since VO2max or a race already describes fitness. <b>Height</b> is not used: energy cost is per kg of body mass.</p>
        <p>The <b>improvement plan</b> appears when the target is at least 2% faster than recommended. Factors are applied in turn, each re-computed with the same model:</p>
        <ol><li>Racer-style aid-station stops.</li><li>A pack 1 kg lighter (not below 1.5 kg).</li><li>Durability: hold ${DURABILITY_GAIN * 100}% more of HR reserve (assumption).</li><li>Descending skill: the descent time floor ${DESCENT_GAIN} lower (about 6% faster). Descents are limited by technique, not energy, so this one is measured directly: time saved on descents at the same pace elsewhere.</li><li>Aerobic fitness: the VO2max needed for the remaining gap, solved by bisection.</li></ol>
        <div class="formula">reachable VO2max gain ≈ rate(current VO2max) × (weeks − taper weeks) / 4, at most ${VO2_GAIN_CAP * 100}%</div>
        <p>The rate per 4 weeks is a model assumption: 3% (VO2max under 40), 2% (40–50), 1% (50–60), 0.3% (60+). Beginners improve faster; runners with years of training may gain about 1% a year. When the gain needed is beyond reach, the app gives a <b>realistic target</b>: the time after the factors plus the reachable VO2max gain.</p>
        <p>The <b>training plan</b> has four phases: base (~40%), build (~35%), peak (the rest) and taper. Weekly climbing is about 0.6 / 0.9 / 1.2 × the course ascent; the long run about 30 / 45 / 60% of the target time (at most 2.5 / 4 / 6 h). These are rules of thumb. The taper follows Bosquet's (2007) meta-analysis: about 2 weeks, volume cut by 41–60%, intensity kept.</p>`,
      },
      {
        id: 'sci-limits', h: '13. Limits of the model',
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
      <div class="sci-actions"><a class="btn small" href="${README}" target="_blank" rel="noopener">📖 ${L.readme}</a>
      <div class="sci-lang" role="group" aria-label="Language">
        <button type="button" data-lang="vi" class="${lang === 'vi' ? 'on' : ''}">VI</button><button type="button" data-lang="en" class="${lang === 'en' ? 'on' : ''}">EN</button>
      </div></div>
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
        ${s.more ? `<a class="sci-more" href="${README_AT(s.more)}" target="_blank" rel="noopener">${L.more} →</a>` : ''}
        ${s.tryIt ? `<div class="sci-try"><span class="sci-try-l">${L.try}</span><input type="range" id="sciGrade" min="-40" max="40" step="1" value="12" aria-label="${L.try}"><b id="sciGradeV"></b><span id="sciGradeOut"></span></div>` : ''}
      </details>`).join('')}
    <p class="sci-refs">${L.refs.replace('{README}', README).replace('{REFS}', README_AT('#references'))}</p>`;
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
      $('sciGradeOut').innerHTML = `C = <b>${minettiCost(i).toFixed(2)}</b> J/kg/m · ${lang === 'en' ? 'factor' : 'hệ số'} <b>${f.toFixed(2)}×</b>${f === TECHNICALITY.mixed && g < 0 ? (lang === 'en' ? ' (descent floor)' : ' (giá trị tối thiểu khi đổ dốc)') : ''} · ${L.tryPace}: <b>${fmtPace(flat * f)}/km</b> · ${mode}`;
    };
    slider.addEventListener('input', upd); upd();
  }
}
