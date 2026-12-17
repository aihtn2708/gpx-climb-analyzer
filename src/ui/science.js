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
    title: 'Khoa học đằng sau chiến thuật',
    lead: 'Bạn có bao giờ thắc mắc vì sao app bảo bạn chống gậy đi bộ ở con dốc này, chạy ở đoạn kia, hay tới CP C2 lúc 8:10? Phần này kể lại từng bước app "nghĩ" ra kế hoạch: từ file GPX tới từng khúc 100 m, thời gian, nhịp tim và lời khuyên. Biểu đồ được vẽ thẳng từ công thức app đang dùng, nên bạn thấy gì ở đây thì app tính đúng như vậy.',
    toc: 'Mục lục', readme: 'Đọc README', more: 'Chi tiết kỹ thuật trong README',
    refs: 'Muốn đọc kỹ hơn? Tài liệu đầy đủ (kiến trúc, thuật toán, công thức) nằm trong <a href="{README}" target="_blank" rel="noopener">README trên GitHub</a>, kèm <a href="{REFS}" target="_blank" rel="noopener">danh sách tài liệu tham khảo</a>.',
    xGrade: 'độ dốc', yVsFlat: 'so với đường bằng', cMinetti: 'Minetti C(i) ÷ 3.6', cFactor: 'hệ số thời gian (trail thường)', cTrail: 'năng lượng thật trên trail',
    xCourse: 'phần cung đường đã đi', yTime: 'hệ số thời gian', cFlatDown: 'đường bằng / đổ dốc', cUphill: 'leo dốc',
    xHours: 'thời gian đua (thang log)', yHrr: '% dự trữ nhịp tim', cHold: 'mức nỗ lực giữ nổi',
    yStop: 'phút dừng', try: 'Thử kéo độ dốc', tryPace: 'nếu pace đường bằng của bạn là 7:50/km',
    sections: [
      {
        id: 'sci-pipeline', h: '1. Từ file GPX tới kế hoạch đua', more: '#pipeline-gpx--ranked-segments',
        body: `<ol class="flow"><li><b>File GPX</b>: đường chạy, độ cao và các CP mà BTC gắn sẵn.</li><li><b>Hồ sơ độ cao</b>: đo quãng đường, chia đều mỗi 10 m, "là phẳng" nhiễu GPS.</li><li><b>Các con dốc</b>: tìm chân dốc và đỉnh, gộp những dốc nối nhau, bỏ đoạn bằng ở hai đầu, xếp hạng dốc gắt.</li><li><b>Kế hoạch</b>: cắt cung đường thành từng khúc 100 m. Mỗi khúc tốn bao lâu tuỳ độ dốc, độ mệt và thời gian dừng CP, rồi app "chia" sao cho vừa khít mục tiêu sub của bạn.</li><li><b>Thể trạng</b> (nếu bạn nhập): mỗi khúc nặng cỡ nào với tim phổi của bạn → nhịp tim, năng lượng, mục tiêu hợp sức.</li><li><b>Lời khuyên và thẻ bỏ túi</b>: rút ra từ chính các con số của kế hoạch.</li></ol>
        <p>Mọi phép tính chạy ngay trên máy bạn. App chỉ ra Internet khi bạn bấm lấy độ cao DEM hoặc thời tiết.</p>`,
      },
      {
        id: 'sci-course', h: '2. Đọc cung đường: dốc thật và dốc "ảo"', more: '#algorithms-step-by-step',
        body: `<p>Độ cao từ GPS hay bị nhiễu: đang chạy đường bằng mà số liệu nhảy lên xuống vài mét. Kết quả là những "bức tường 30–40%" chỉ dài vài bước, và tổng leo bị phình to. Vì vậy app chia lại cung đường thành các mốc đều <b>10 m</b> (khoảng cách đo bằng công thức haversine trên mặt cầu Trái Đất), rồi lấy trung bình độ cao trong mỗi <b>60 m</b> để làm mượt.</p>
        <p><b>Tìm con dốc.</b> Một đỉnh chỉ được tính khi đường đã đổ xuống ít nhất 10 m sau nó, nên mấy cái gò nhỏ không cắt đôi con dốc. Hai dốc nối nhau, chỗ võng ở giữa không quá 20% độ cao của dốc nhỏ hơn, thì gộp làm một. Cũng giống runner vẫn gọi "con dốc dài 3 km" dù giữa chừng có đoạn thoải. Đoạn bằng (dưới 2%) ở chân và đỉnh bị cắt bỏ. Dốc nào leo từ 50 m và trung bình từ 3% trở lên mới được giữ lại.</p>
        <div class="formula">FIETS = H² / (10 · D) &nbsp;&nbsp;(H = độ cao leo, m; D = chiều dài, m)</div>
        <p>FIETS ưu tiên dốc <i>gắt</i> hơn dốc <i>dài</i>: leo 300 m trong 2 km "đau" hơn leo 300 m trong 5 km. Vì thế app dùng nó để chọn "ĐOẠN GẮT NHẤT" trên poster. Hạng Cat 4 → HC tính kiểu Strava: chiều dài × độ dốc trung bình.</p>`,
      },
      {
        id: 'sci-energy', h: '3. Dốc "ăn" bao nhiêu sức? (Minetti 2002)', more: '#model-and-outputs',
        body: `<p>Nhóm nghiên cứu của Minetti cho người chạy trên máy chạy nghiêng ở nhiều độ dốc và đo năng lượng tiêu hao. Kết quả là một đường cong cho biết cần bao nhiêu năng lượng (J) để đưa 1 kg cơ thể đi 1 m ở độ dốc <i>i</i>:</p>
        <div class="formula">C(i) = 155.4 i⁵ − 30.4 i⁴ − 43.3 i³ + 46.3 i² + 19.5 i + 3.6 &nbsp;J/kg/m</div>
        <p>Đường bằng tốn 3.6. App giả định bạn <b>chạy theo cảm nhận, giữ nỗ lực đều chứ không giữ pace đều</b>, đúng tinh thần "lên dốc chậm, xuống dốc nhanh". Khúc nào tốn gấp đôi năng lượng thì mất gấp đôi thời gian: <b>hệ số thời gian = C(i) / 3.6</b>. Dốc 12% mất khoảng 1.8 lần thời gian so với đường bằng, 18% khoảng 2.3 lần, 25% khoảng 3 lần.</p>
        <p><b>Đổ dốc thì khác.</b> Về lý thuyết bạn có thể lao rất nhanh vì tốn ít sức. Nhưng trên đường mòn đá lởm chởm, trơn trượt, giới hạn là đôi chân và kỹ thuật. Nên app đặt "trần" tốc độ xuống dốc theo địa hình: đường dễ ${TECHNICALITY.smooth}, trail thường ${TECHNICALITY.mixed}, đường kỹ thuật ${TECHNICALITY.technical}. Tức là đổ dốc nhanh nhất cũng chỉ khoảng ${(1 / TECHNICALITY.smooth).toFixed(2)} / ${(1 / TECHNICALITY.mixed).toFixed(2)} / ${(1 / TECHNICALITY.technical).toFixed(2)} lần tốc độ chạy bằng.</p>`,
        chart: 'energy', tryIt: true,
      },
      {
        id: 'sci-modes', h: '4. Khi nào chạy, khi nào chống gậy đi bộ?', more: '#model-and-outputs',
        body: `<p>Dân trail ai cũng từng gặp cảnh này: ở dốc gắt, người power hike cạnh mình đi không chậm hơn mình đang cố chạy, mà tim lại nhẹ hơn. Lý do là dốc càng gắt, đi bộ nhanh càng tiết kiệm sức hơn chạy. Còn trên đường bằng, nếu "chạy" chậm hơn khoảng 1.6 m/s (≈ ${fmtPace(1000 / MODES.walkSpeed)}/km) thì đi bộ nhanh còn hiệu quả hơn. App chọn cách di chuyển theo cả độ dốc lẫn tốc độ trong kế hoạch:</p>
        <table class="sci-table"><tr><th>Khi gặp</th><th>Bạn nên</th></tr>
        <tr><td>dốc dưới ${MODES.mixed}%</td><td>chạy</td></tr>
        <tr><td>${MODES.mixed}–${MODES.hike}%, còn chạy nhanh hơn ${MODES.walkSpeed} m/s</td><td>chạy xen đi bộ</td></tr>
        <tr><td>từ ${MODES.hike}%, hoặc ${MODES.mixed}–${MODES.hike}% mà chậm hơn ${MODES.walkSpeed} m/s</td><td>chống gậy đi bộ dốc (power hike)</td></tr>
        <tr><td>đổ dốc, gắt hơn ${MODES.steepDown}%</td><td>xuống dốc gắt: bước ngắn, nhìn đường</td></tr></table>`,
      },
      {
        id: 'sci-fatigue', h: '5. Mệt dần theo cây số và cách chia sức', more: '#model-and-outputs',
        body: `<p>Dữ liệu GPS từ các giải ultra địa hình (Kerhervé 2015, 2016) cho thấy runner chậm dần tới khoảng 70–90% cung đường, rồi "nước rút" nhẹ ở đoạn cuối. Điều thú vị: tốc độ leo dốc giảm ít hơn chạy bằng và đổ dốc. Có lẽ vì lên dốc ai cũng đã đi chậm sẵn, còn chạy bằng và đổ dốc mới là lúc chân mỏi lộ rõ. App mô phỏng như sau:</p>
        <div class="formula">mệt(x) = 1 + f · min(1, x / ${FATIGUE_PLATEAU}) · (lên dốc ? ${UPHILL_FATIGUE} : 1)</div>
        <p><i>x</i> là phần cung đường đã đi (0–1). <i>f</i> là chiến lược chia sức: mặc định +10% (chậm dần, kiểu phổ biến nhất), 0 (đều), hoặc âm (negative split: nửa sau nhanh hơn, dành cho ai tự tin cuối giải vẫn còn "pin").</p>
        <p><b>Kiểu VĐV.</b> Nếu bạn là "dê núi" leo khoẻ, phần chậm thêm khi lên dốc được giảm ${CLIMB_EFFORT_STEP * 100}%. Nếu muốn giữ sức ở dốc, nó tăng ${CLIMB_EFFORT_STEP * 100}%. Tổng thời gian vẫn đúng mục tiêu, các đoạn khác tự bù lại.</p>`,
        chart: 'fatigue',
      },
      {
        id: 'sci-solve', h: '6. App chia thời gian cho vừa mục tiêu thế nào?', more: '#model-and-outputs',
        body: `<p>Cung đường được cắt thành từng khúc 100 m, luôn cắt đúng tại CP. Mỗi khúc có một <b>trọng số</b> = chiều dài × hệ số dốc × độ mệt. Hiểu nôm na: "khúc này bằng bao nhiêu km đường bằng". Thời gian của khúc = trọng số × <i>p</i>, với <i>p</i> là pace đường bằng của bạn. Vì tổng thời gian tăng đều theo <i>p</i>, mục tiêu sub nào cũng chỉ có đúng một đáp án:</p>
        <div class="formula">p = (mục tiêu − dừng ở CP − chặng đã khoá − đoạn giới hạn HR) / tổng trọng số còn lại</div>
        <p><b>Khoá chặng.</b> Chặng nào bạn tự nhập thời gian thì app giữ y nguyên tới từng giây, phần thời gian còn lại chia cho các chặng khác. <b>Giới hạn nhịp tim.</b> Khúc nào tim vượt ngưỡng thì cho đi chậm lại đúng bằng tốc độ ở ngưỡng, rồi chia lại (lặp vài vòng tới khi ổn). Nếu không còn đủ thời gian cho phần còn lại, app nói thẳng: với ngưỡng tim này thì mục tiêu này chưa với tới.</p>
        <p><b>km-effort</b> (ITRA) = km + D+/100, cách dân trail hay dùng để so độ khó giữa các giải. Ví dụ Prenn 52 km, +2 318 m ≈ 75 km-effort.</p>`,
      },
      {
        id: 'sci-stops', h: '7. Dừng ở CP bao lâu là hợp lý?', more: '#model-and-outputs',
        body: `<p>Ai chạy ultra cũng biết: ghé trạm nước khác hẳn trạm tiếp tế lớn có drop bag, và người đua thành tích khác người đi trải nghiệm. Vì vậy app không cho mọi CP dừng như nhau:</p>
        <div class="formula">dừng = mức cơ bản (kiểu dừng, loại trạm) × (1 + ${STOP_LATE} × phần cung đường đã đi)</div>
        <table class="sci-table"><tr><th>Kiểu dừng</th><th>trạm nước</th><th>tiếp tế</th><th>trạm lớn</th></tr>
        ${Object.entries(STOP_PROFILES).map(([k, v]) => `<tr><td>${{ racer: 'đua thành tích', typical: 'phổ biến', relaxed: 'thong thả' }[k] || k}</td><td>${v.water}′</td><td>${v.aid}′</td><td>${v.major}′</td></tr>`).join('')}</table>
        <p>Mức cơ bản theo hướng dẫn của các HLV: 2–4 phút ở trạm vừa, 5–10 phút ở trạm lớn có thay đồ. Càng về cuối càng dừng lâu hơn (+30%, ước lượng của app): ăn nhiều hơn, dán lại chân, đầu óc cũng chậm hơn. Mẹo nhỏ: mỗi phút "nán lại" ở CP, nhân với số CP, là bấy nhiêu phút về đích muộn hơn.</p>`,
        chart: 'stops',
      },
      {
        id: 'sci-fuel', h: '8. Ăn uống: nạp đều, đừng đợi đói', more: '#model-and-outputs',
        body: `<p>Mặc định mỗi giờ di chuyển: 60 g carb, 500 ml nước và 400 mg natri. Mỗi chặng, app tính sẵn bạn cần mang bao nhiêu tới CP kế tiếp. ISSN khuyên nước uống nên có trên 575 mg natri mỗi lít.</p>
        <p>60–90 g carb/giờ là mức thường được khuyên, nhưng thực tế nhiều người chỉ "nuốt" được 20–60 g/giờ. Vì vậy hãy tập ăn trong các buổi chạy dài trước giải, đừng để tới ngày đua mới thử gel lần đầu. Nếu bạn nhập cân nặng, app còn ước tính tổng kcal đốt và phần carb bù được. Phần còn lại cơ thể phải lấy từ mỡ và glycogen dự trữ; hụt nhiều là dễ "đập tường".</p>`,
      },
      {
        id: 'sci-hr', h: '9. Tim phổi của bạn nói gì? (sinh lý và nhịp tim)', more: '#heart-rate-and-runner-physiology',
        body: `<p>Phần này chỉ chạy khi bạn nhập thể trạng. Ý tưởng: mỗi khúc đường cần bao nhiêu oxy, và với "động cơ" VO2max của bạn thì đó là bao nhiêu phần trăm sức.</p>
        <div class="formula">VO2 = 3.5 + C<sub>trail</sub> · v · tải · hiệu quả(t) / 20.1 &nbsp;ml/kg/phút</div>
        <p><i>v</i> là tốc độ theo kế hoạch (m/phút), 20.1 J ứng với 1 ml oxy, tải = (cân nặng + balo) / cân nặng. Balo 2.5 kg với người 62 kg là nặng thêm 4% mỗi bước. C<sub>trail</sub> là đường cong Minetti cộng hai điều chỉnh cho đường mòn. Một là đổ dốc kỹ thuật phải phanh nên vẫn tốn sức (tối thiểu ${TERRAIN.smooth.floor} / ${TERRAIN.mixed.floor} / ${TERRAIN.technical.floor} lần đường bằng). Hai là mặt đường gồ ghề tốn hơn máy chạy (×${TERRAIN.smooth.mult} / ×${TERRAIN.mixed.mult} / ×${TERRAIN.technical.mult}). Chạy lâu thì "máy" cũng kém hiệu quả dần: +${ECON_DRIFT * 100}% sau ${DRIFT_MIN / 60} giờ (Zanini 2025 đo được mức giảm 5.8% sau 120 phút).</p>
        <div class="formula">%VO2R = (VO2 − 3.5) / (VO2max − 3.5) &nbsp;&nbsp; HR = HR<sub>nghỉ</sub> + (%VO2R + trôi) · (HR<sub>max</sub> − HR<sub>nghỉ</sub>)</div>
        <p>Phần trăm dự trữ nhịp tim gần bằng phần trăm dự trữ oxy (Swain & Leutholtz 1997), nên app đổi được ra nhịp tim. Chạy lâu thì tim còn tăng dần dù pace không đổi (cardiac drift, Wynne). App cộng dần tới +${DRIFT_MAX * 100}% HRR sau ${DRIFT_MIN / 60} giờ. Đó là lý do cuối giải bạn thấy tim cao hơn ở cùng tốc độ.</p>
        <p><b>Thiếu số liệu thì ước.</b> HR max = 208 − 0.7 × tuổi (Tanaka 2001). VO2max lấy từ thành tích gần đây theo bảng VDOT của Daniels, hoặc 15.3 × HRmax / HRnghỉ (Uth 2004, khá thô).</p>
        <p><b>Giải càng dài, bạn càng phải chạy "nhẹ tim".</b> Nhịp tim trung bình ở các giải trail 25 / 50 / 80 / 160 km lần lượt là 164 / 150 / 138 / 119 bpm (2.5 / 6.3 / 11.6 / 25 giờ). <b>Mục tiêu hợp sức</b> chính là thời gian T mà mức nỗ lực kế hoạch cần đúng bằng mức người ta giữ nổi trong T giờ. Kế hoạch đòi cao hơn thì mục tiêu đang tham vọng; thấp hơn thì bạn còn dư sức nhắm nhanh hơn.</p>`,
        chart: 'sustain',
      },
      {
        id: 'sci-env', h: '10. Trời sáng, trời tối và thời tiết', more: '#compared-with-coros-pace-strategy',
        body: `<p><b>Giờ mặt trời.</b> App dùng phương trình của NOAA để tính lúc trời hửng sáng, mặt trời mọc, mặt trời lặn và lúc tối hẳn (mặt trời 6° dưới đường chân trời) theo toạ độ điểm xuất phát và ngày đua. Đoạn nào bạn chạy trước lúc trời sáng hoặc sau lúc tối thì nhớ bật đèn đầu; app ghi luôn lên thẻ bỏ túi. Múi giờ mặc định đoán từ kinh độ (Việt Nam là UTC+7).</p>
        <p><b>Thời tiết.</b> Lấy từ Open-Meteo, đúng giờ bạn dự kiến tới từng CP. Giải trong 16 ngày tới thì dùng dự báo; ngày đã qua dùng số liệu thực; xa hơn nữa lấy cùng ngày năm trước để tham khảo. App nhắc khi cảm giác nóng từ 26 °C (uống thêm, bổ sung muối), lạnh từ 10 °C trở xuống (áo gió, giữ ấm), và khả năng mưa từ 40% (đường trơn, đổ dốc chậm lại).</p>`,
      },
      {
        id: 'sci-raceday', h: '11. Ngày đua: đang chạy mà lệch kế hoạch thì sao?', more: '#compared-with-coros-pace-strategy',
        body: `<p>Tới CP nào, bạn nhập giờ thực tế. App so thời gian di chuyển thật với kế hoạch (không tính lúc dừng):</p>
        <div class="formula">tỉ lệ = (giờ thực tế − dừng trước đó) / (giờ kế hoạch − dừng trước đó)</div>
        <p>Ví dụ bạn đang chậm hơn 8%: app giả định bạn tiếp tục chậm như vậy, nhân các chặng còn lại với tỉ lệ này, cộng thời gian dừng CP, rồi cho bạn giờ tới mới, còn dư bao nhiêu so với COT và giờ về đích dự kiến. Biết sớm để kịp chỉnh: ăn thêm, đi chậm lại ở dốc, hay chấp nhận một mục tiêu mới.</p>`,
      },
      {
        id: 'sci-limits', h: '12. Những điều mô hình chưa biết',
        body: `<ul><li>Công thức là trung bình của nhiều người, không phải kết quả đo của riêng bạn trong phòng lab. HR max theo tuổi có thể lệch khoảng ±10 bpm; nếu bạn biết HR max thật thì nhập vào, chính xác hơn rất nhiều.</li><li>Độ cao GPS luôn có sai số. Làm mượt và DEM giúp nhiều nhưng không hết.</li><li>Độ khó kỹ thuật chỉ có một mức (dễ / trung bình / kỹ thuật) cho cả cung đường, trong khi thực tế có đoạn đường đất êm, có đoạn đá tảng.</li><li>Nắng nóng, độ cao, thiếu ngủ, chấn thương hay kẹt đường ở đoạn single track chưa được tính.</li><li>Kế hoạch là để chuẩn bị, không phải lời tiên tri. Ngày đua, hãy lắng nghe cơ thể và chạy theo cảm nhận.</li></ul>`,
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
        <p><b>Estimates when data is missing</b>: HRmax = 208 − 0.7 × age (Tanaka 2001); VO2max from a recent race by Daniels' VDOT, or 15.3 × HRmax / HRrest (Uth 2004, rough).</p>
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
      $('sciGradeOut').innerHTML = `C = <b>${minettiCost(i).toFixed(2)}</b> J/kg/m · ${lang === 'en' ? 'factor' : 'hệ số'} <b>${f.toFixed(2)}×</b>${f === TECHNICALITY.mixed && g < 0 ? (lang === 'en' ? ' (descent floor)' : ' (sàn xuống dốc)') : ''} · ${L.tryPace}: <b>${fmtPace(flat * f)}/km</b> · ${mode}`;
    };
    slider.addEventListener('input', upd); upd();
  }
}
