/* ==========================================================================
   ANTFLOW v6.3 — MONOCHROME PITCH DECK CONTROLLER & PROCEDURAL VECTOR ENGINE
   ========================================================================== */

(() => {
  const SLIDE_W = 1600;
  const SLIDE_H = 900;

  /* ------------------------------------------------------------------------
     1. VIETNAMESE SPEAKER NOTES (SYNCHRONIZED 1:1 WITH 12 ENGLISH SLIDES)
     ------------------------------------------------------------------------ */
  const SPEAKER_NOTES = [
    {
      title: '01 · ANTFLOW — AUTONOMOUS SECURITY',
      duration: '~20 giây · Mở màn & Định vị',
      points: [
        'Chào ban giám khảo. Em đại diện nhóm giới thiệu <strong>AntFlow (v6.3)</strong> — không gian điều phối <strong>Đội ngũ Nhân viên An ninh Số</strong> hỗ trợ kỹ sư bảo mật xử lý sự cố cho hệ thống Fintech và SuperApp.',
        'Trọng tâm của AntFlow là <strong>rút ngắn khâu tái hiện lỗ hổng, dựng luật chặn tạm và chuẩn bị bản vá đã kiểm chứng</strong> — trong khi <strong>con người luôn giữ toàn quyền phê duyệt trên Production</strong>.'
      ]
    },
    {
      title: '02 · VIETNAM\'S FINTECH EXPOSURE GAP',
      duration: '~45 giây · Số liệu báo chí uy tín Việt Nam & Thông tư 77',
      points: [
        'Nhìn vào bức tranh thực tế tại Việt Nam từ các báo cáo chính thống đăng trên <strong>Tuổi Trẻ, VnExpress và Báo Điện tử Chính phủ</strong>:',
        '<strong>Hiệp hội An ninh mạng Quốc gia (NCA — Tuổi Trẻ):</strong> hơn <strong>659.000 vụ tấn công mạng</strong> năm 2024, <strong>46,15%</strong> cơ quan doanh nghiệp bị đánh ít nhất một lần. Biểu đồ ô vuông nói đơn giản: <strong>cứ 100 tổ chức thì 46 tổ chức bị tấn công</strong> (APT <strong>26,14%</strong>, Ransomware <strong>14,6%</strong>).',
        '<strong>Viettel Cyber Security (VnExpress):</strong> ngành <strong>Tài chính – Ngân hàng</strong> là mục tiêu số 1, đỉnh điểm chiếm tới <strong>71%</strong> tổng số vụ tấn công.',
        '<strong>NCA & Bộ Công an (VnExpress / Báo Chính phủ):</strong> thiệt hại lừa đảo trực tuyến 2024 ước <strong>18.900 tỷ đồng</strong> (<strong>1/220</strong> người dùng smartphone) và <strong>~40.000 tỷ đồng</strong> giai đoạn 2020–2025.',
        'Về pháp lý & vận hành: <strong>Thông tư 77/2025/TT-NHNN</strong> (hiệu lực <strong>01/03/2026</strong>) yêu cầu đánh giá mỗi <strong>3 tháng</strong> và <strong>kịp thời chặn giao dịch rủi ro</strong>, trong khi giao quyền sửa Production trực tiếp cho AI chưa kiểm chứng là điều không thể chấp nhận.'
      ]
    },
    {
      title: '03 · SYSTEM & WORKER ARCHITECTURE',
      duration: '~55 giây · Sơ đồ tổng thể: 5 pha × 3 lớp & 8 AI Workers',
      points: [
        '<strong>5 pha từ trái sang phải:</strong> 4 nguồn tín hiệu (CVE mới, audit mã nguồn, hành vi bất thường, lưu lượng thật) đi qua <strong>Threat Intel</strong> & <strong>Recon</strong> để xác định lỗ hổng có thật sự liên quan, sang <strong>Triage & Hunt</strong> lọc nhiễu, rồi tới tâm điểm <strong>Red Team</strong> — tái hiện khai thác thật trong sandbox.',
        'Từ Red Team, luồng tách đôi: <strong>Containment</strong> dựng luật chặn tạm, <strong>Blue Team</strong> viết bản vá mà không nhìn thấy ghi chú của Red. <strong>Arbiter</strong> chạy <strong>7 bước kiểm tra tự động</strong>; trượt thì gửi lại Red Team (tối đa <strong>12</strong> vòng). Cuối cùng <strong>Security Review</strong> rà mã lần chót.',
        '<strong>Lớp 1 · Agent Harness (thanh trên):</strong> cả 8 worker chạy chung một vòng điều phối — mở công cụ theo từng pha, giới hạn bộ nhớ ngắn và cách ly Red/Blue.',
        '<strong>Lớp 2 · Docker Sandbox (thanh đỏ):</strong> mọi thao tác chạy trong container cắt mạng, quyền mặc định là cấm; hỗ trợ <strong>Node.js/TS & Python</strong>.',
        '<strong>Lớp 3 · Human Approval (thanh đáy):</strong> con người giữ <strong>3 quyết định</strong> — bật luật chặn, merge PR, xác nhận deploy. AI <strong>không bao giờ</strong> tự merge.'
      ]
    },
    {
      title: '04 · INSIDE THE AGENT HARNESS',
      duration: '~55 giây · Vòng lặp của mỗi worker & khác biệt với Claude Code / Codex CLI',
      points: [
        'Slide trước nói cả 8 worker dùng chung <strong>Agent Harness</strong>. Slide này mở bên trong ra: mỗi worker lặp lại 3 nhịp <strong>Think → Act → Observe</strong> — suy nghĩ, gọi một tool, đọc kết quả — cho tới khi nộp kết quả.',
        'Harness bọc vòng lặp đó bằng <strong>5 cơ chế</strong>: (1) mỗi pha chỉ mở đúng tool cần thiết; (2) mọi lần gọi tool qua cổng quyền, mặc định cấm, chạy trong sandbox cắt mạng; (3) bộ nhớ ngắn — giữ <strong>5</strong> kết quả gần nhất, output lớn được cất riêng và làm sạch; (4) lặp cùng hành động <strong>2</strong> lần thì nhắc, <strong>3</strong> lần thì dừng; (5) gần hết số bước thì chỉ còn tool nộp kết quả.',
        'Ví dụ Red Team: pha <strong>EXPLORE</strong> chỉ được đọc code; sang <strong>PROBE & SUBMIT</strong> mới mở công cụ tấn công trong sandbox; <strong>2 bước cuối</strong> chỉ được nộp.',
        '<strong>Khác Claude Code / Codex CLI:</strong> hai công cụ đó cho <em>một</em> model tự do chọn mọi tool, có lập trình viên ngồi theo dõi. AntFlow chạy <strong>8 worker không người trông</strong>, nên harness cố tình siết lại: đúng tool, đúng pha, có giới hạn, mọi bước đều có dấu vết.',
        '<strong>Kết quả:</strong> bản sửa code hợp lệ <strong>25,8% → 98,3%</strong>, review bảo mật đúng <strong>15% → 70%</strong>. Lưu ý trung thực: đây là so với vòng lặp v1 của chính nhóm, <strong>không phải</strong> đo trực tiếp với Claude Code hay Codex.'
      ]
    },
    {
      title: '05 · FROM FLEET MAP TO EVERY ROUTE',
      duration: '~40 giây · Knowledge Graph 2 tầng',
      points: [
        'Đây là màn hình thật trong app. Graph được dựng thẳng từ code bằng phân tích tĩnh, <strong>0 LLM token</strong>.',
        '<strong>Tầng L1 (trên):</strong> bản đồ các service. <code>minibank-mobile</code> gọi sang <code>finledger-pay</code> qua route rút tiền (HTTP) và topic <code>payment.transfer</code> (Kafka). Một CVE trong một repo là thấy ngay các service khác bị kéo theo: <strong>2/2</strong> đường tấn công liên dịch vụ đi tới điểm ghi sổ cái.',
        '<strong>Tầng L2 (dưới):</strong> bấm vào <code>finledger-pay</code> là thấy từng route đi qua lớp chặn nào (<code>requireAuth</code>, <code>requireRole</code>) rồi chạm tới <strong>19</strong> điểm ghi sổ cái / gọi LLM. Red Team dùng chính graph này để biết nên tấn công vào đâu, thay vì đoán.',
        'Nhờ biết đường đi thật, <strong>20/52</strong> cảnh báo vô hại được đóng sớm vì không chạm tới được hoặc không khai thác được.'
      ]
    },
    {
      title: '06 · PAIRED A/B ON 4 ACADEMIC CORPORA & 7 AUTOMATED CHECKS',
      duration: '~60 giây · Đối chứng A/B Học thuật (báo cáo đủ cỡ mẫu n & p-value)',
      points: [
        'Đánh giá <strong>Paired A/B (Without v1 vs With Harness v2)</strong> trên 4 bộ dữ liệu học thuật kèm cỡ mẫu <code>n</code> minh bạch:',
        '<strong>Nhóm cơ chế cổng & cú pháp:</strong> Tập <code>BadPatch</code> (<code>n=10</code> mẫu lỗi, <code>0/3</code> từ chối nhầm) tăng từ <code>4/10</code> lên <strong>10/10</strong>; trên <strong>SWE-bench Lite (n=120)</strong> sửa Python hợp lệ tăng <strong>25,8% → 98,3%</strong> (<em>p</em> = 0); trên <strong>CVE-Bench (n=40)</strong> phủ đủ <strong>40/40</strong> CVE qua <code>7</code> nhóm.',
        '<strong>Nhóm thực nghiệm Live LLM (phương sai mẫu hữu hạn):</strong> Trên <strong>CyberSecEval v2 (n=20)</strong>, <strong>Security Review</strong> (đọc thêm mã xung quanh) nâng độ chính xác <strong>15,0% → 70,0%</strong> (<em>p</em> = 0.0034); trên <strong>SecBench.js (n=24, 2 LLM)</strong> nâng tỷ lệ vá gốc <strong>50,0% → 62,5%</strong> (<em>p</em> = 0.375, giảm <strong>-35,5%</strong> input token ở vòng 1).'
      ]
    },
    {
      title: '07 · PROOF BEFORE APPROVAL',
      duration: '~40 giây · Hồ sơ bằng chứng ca thực tế trên Incident Command',
      points: [
        'Ảnh chụp demo thật ca <code>CRITICAL GHSA-jf85-cpcp-j695</code> trên <code>minibank-mobile</code>:',
        '<strong>7/7 bước kiểm tra PASS</strong>, <strong>4/4</strong> biến thể tấn công chưa từng thấy của ca này bị chặn (<strong>0</strong> lọt), Security Review xác nhận đạt.',
        '<strong>Historical Hunt 30 ngày</strong> ghi nhận <strong>5</strong> dấu vết khớp trong quá khứ kèm thời điểm đầu/cuối; mỗi lỗ hổng có <strong>1 bản sao mã riêng và 1 Draft PR</strong>, AI <strong>vĩnh viễn không có quyền</strong> deploy hay merge.'
      ]
    },
    {
      title: '08 · NOT A PROMPT. A RUN YOU CAN AUDIT.',
      duration: '~45 giây · Log thật của một sự cố, từ đầu đến cuối',
      points: [
        'Thay vì nói, nhóm em cho xem <strong>log thật</strong> của một ca CRITICAL: CVE <code>GHSA-jf85</code> (lodash) trên <code>minibank-mobile</code>, chạy ngày 24/11. Mỗi dòng là một sự kiện được lưu lại, có giờ và hash.',
        '<strong>Code</strong> phát hiện lockfile đang dùng <code>lodash 4.17.11</code> và tìm ra đường gọi <code>PATCH /me/preferences → me.ts:13</code>, không có lớp chặn nào.',
        '<strong>AI Red Team</strong> đọc file đó rồi gửi <strong>một request thật</strong> vào sandbox. Gọi lại <code>/me/limits</code> thì <code>isPremium</code> đổi từ <strong>false sang true</strong>: tài khoản thường được nâng hạn mức. PoC bị khoá bằng hash để không ai sửa được.',
        '<strong>AI Blue Team</strong> nâng lodash lên <code>4.17.21</code> trên nhánh riêng. Sau đó <strong>code</strong> (không phải model) chạy lại 7 bước kiểm tra: <strong>7/7 đạt</strong>, PoC cũ không còn tác dụng, diff chỉ chạm file dependency.',
        'Tổng cộng khoảng <strong>2 phút</strong> và ~10,8k token, rồi dừng lại chờ <strong>người duyệt</strong>. AI đề xuất, code kiểm chứng, con người quyết định. Đây là điểm khác với việc chỉ đưa prompt bảo model sửa.'
      ]
    },
    {
      title: '09 · HUMAN-CENTERED 3D SOC CAMPUS',
      duration: '~40 giây · Không gian phối hợp Người – AI có kiểm soát',
      points: [
        'Đội hình cố định <strong>8 Digital Workers</strong> vận hành trên <strong>một Agent Harness</strong> chung, mỗi worker chỉ có quyền tối thiểu.',
        '<strong>Khuôn viên SOC 3D</strong> và <strong>SOC War Room 1 chiều</strong> giúp quan sát trực quan tiến độ mà vẫn cách ly Red/Blue.',
        'Con người nắm trọn <strong>3 quyết định vận hành</strong>: Duyệt Khiên, Merge PR, và Xác nhận Deploy.'
      ]
    },
    {
      title: '10 · WHERE ANTFLOW FITS',
      duration: '~35 giây · So sánh với các công cụ hiện có',
      points: [
        '<strong>Đọc bảng theo cột:</strong> 5 bước xử lý một lỗ hổng là Phát hiện · Chứng minh exploit · Sửa · Khoanh vùng · Người duyệt. Mỗi nhóm công cụ hiện nay chỉ mạnh ở <strong>một hai bước</strong>.',
        '<strong>SAST/SCA</strong> (Semgrep, Snyk, OSV) quét nhanh nhưng đổ về rất nhiều cảnh báo, không chứng minh exploit, không sửa. <strong>AI Autofix</strong> (Copilot Autofix, SWE-agent) sửa nhanh nhưng một model tự chấm bài của chính nó. <strong>CRS/Pentest</strong> (Buttercup, PentestGPT) tìm lỗi sâu nhưng dừng ở phát hiện hoặc bản vá, production không được bảo vệ trong lúc chờ.',
        '<strong>AntFlow phủ cả chuỗi bàn giao:</strong> tín hiệu → exploit chạy thật trong sandbox → khiên tạm thời → bản vá đã kiểm tra → PR chờ người duyệt. Nhóm em <strong>bổ trợ</strong> cho scanner sẵn có chứ không thay thế.',
        'Câu chuyển: <em>"Giờ nhóm em xin demo trực tiếp trên hệ thống."</em>'
      ]
    }
  ];

  /* ------------------------------------------------------------------------
     2. SIGNATURE PIXEL-CROSS SVG INJECTOR (5x3 CHECKERED MATRIX GLYPH)
     ------------------------------------------------------------------------ */
  function createPixelCrossSVG(small = false) {
    const cls = small ? 'px-cross sm' : 'px-cross';
    return `
      <svg class="${cls}" viewBox="0 0 28 14" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="0"  y="0"  width="4" height="4" fill="#E4E4E7"/>
        <rect x="6"  y="0"  width="4" height="4" fill="#FFFFFF"/>
        <rect x="18" y="0"  width="4" height="4" fill="#FFFFFF"/>
        <rect x="24" y="0"  width="4" height="4" fill="#E4E4E7"/>
        <rect x="3"  y="5"  width="4" height="4" fill="#A1A1AA"/>
        <rect x="12" y="5"  width="4" height="4" fill="#FFFFFF"/>
        <rect x="21" y="5"  width="4" height="4" fill="#A1A1AA"/>
        <rect x="0"  y="10" width="4" height="4" fill="#E4E4E7"/>
        <rect x="6"  y="10" width="4" height="4" fill="#FFFFFF"/>
        <rect x="18" y="10" width="4" height="4" fill="#FFFFFF"/>
        <rect x="24" y="10" width="4" height="4" fill="#E4E4E7"/>
      </svg>
    `.trim();
  }

  function hydratePixelCrosses() {
    document.querySelectorAll('[data-px-cross]').forEach((el) => {
      const isSm = el.getAttribute('data-px-cross') === 'sm';
      el.outerHTML = createPixelCrossSVG(isSm);
    });
  }

  /* ------------------------------------------------------------------------
     3. PROCEDURAL 3D ORGANIC WIREFRAME CONTOUR-WAVE SVG ENGINE
     Produces delicate silver folded-ribbon parametric meshes like the template
     ------------------------------------------------------------------------ */
  function generateWireframeSVG(variant) {
    const configs = {
      'cover-mesh': {
        w: 760,
        h: 620,
        strands: 34,
        steps: 64,
        fn: (u, v) => {
          const x = 110 + u * 540 + Math.sin(u * Math.PI * 2.1 + v * 3.1) * 85;
          const y = 70 + v * 470 + Math.cos(u * Math.PI * 1.8 - v * 2.4) * 68 - Math.sin(u * Math.PI) * 55;
          return [x, y];
        }
      },
      'corner-top': {
        w: 520,
        h: 320,
        strands: 26,
        steps: 52,
        fn: (u, v) => {
          const x = 30 + u * 470 + Math.sin(v * Math.PI * 1.6 + u * 2.2) * 54;
          const y = 24 + v * 220 + Math.sin(u * Math.PI * 2.4 + v * 2.1) * 46;
          return [x, y];
        }
      },
      'bottom-drift': {
        w: 620,
        h: 300,
        strands: 28,
        steps: 58,
        fn: (u, v) => {
          const x = 20 + u * 580 + Math.cos(v * Math.PI * 2.0 + u * 1.8) * 48;
          const y = 110 + v * 170 - Math.sin(u * Math.PI * 1.9 + v * 2.7) * 74;
          return [x, y];
        }
      },
      'left-wave': {
        w: 640,
        h: 420,
        strands: 30,
        steps: 58,
        fn: (u, v) => {
          const x = -20 + u * 620 + Math.sin(v * Math.PI * 1.8 + u * 2.6) * 64;
          const y = 115 + v * 265 + Math.cos(u * Math.PI * 2.2 - v * 2.2) * 68;
          return [x, y];
        }
      }
    };

    const cfg = configs[variant] || configs['bottom-drift'];
    const paths = [];

    // Longitudinal silk strands
    for (let s = 0; s < cfg.strands; s++) {
      const v = s / (cfg.strands - 1);
      const d = [];
      for (let i = 0; i <= cfg.steps; i++) {
        const u = i / cfg.steps;
        const [x, y] = cfg.fn(u, v);
        d.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`);
      }
      const alpha = (0.04 + Math.sin(v * Math.PI) * 0.2).toFixed(3);
      paths.push(
        `<path d="${d.join(' ')}" stroke="rgba(255,255,255,${alpha})" stroke-width="0.72" fill="none"/>`
      );
    }

    // Subtle transverse wireframe ribs
    const ribs = 14;
    for (let r = 0; r <= ribs; r++) {
      const u = r / ribs;
      const d = [];
      for (let s = 0; s < cfg.strands; s++) {
        const v = s / (cfg.strands - 1);
        const [x, y] = cfg.fn(u, v);
        d.push(`${s === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`);
      }
      const alpha = (0.03 + Math.sin(u * Math.PI) * 0.1).toFixed(3);
      paths.push(
        `<path d="${d.join(' ')}" stroke="rgba(255,255,255,${alpha})" stroke-width="0.55" fill="none"/>`
      );
    }

    return `<svg viewBox="0 0 ${cfg.w} ${cfg.h}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${paths.join('')}</svg>`;
  }

  function hydrateWireframes() {
    document.querySelectorAll('[data-wireframe]').forEach((el) => {
      const variant = el.getAttribute('data-wireframe');
      el.innerHTML = generateWireframeSVG(variant);
    });
  }

  /* ------------------------------------------------------------------------
     4. DECK STATE, VIEWPORT SCALING & NAVIGATION
     ------------------------------------------------------------------------ */
  const slides = Array.from(document.querySelectorAll('.slide'));
  const totalSlides = slides.length;
  let currentIndex = 0;

  const hudCounter = document.getElementById('hud-counter');
  const notesTitle = document.getElementById('notes-slide-title');
  const notesDuration = document.getElementById('notes-duration');
  const notesList = document.getElementById('notes-list');
  const gridCards = document.getElementById('grid-cards');
  const btnNotes = document.getElementById('btn-notes');
  const btnGrid = document.getElementById('btn-grid');

  function updateScale() {
    const notesOpen = document.body.classList.contains('notes-open');
    const availW = window.innerWidth - (notesOpen ? 400 : 0) - 24;
    const availH = window.innerHeight - 24;
    const scale = Math.min(availW / SLIDE_W, availH / SLIDE_H);
    document.documentElement.style.setProperty('--deck-scale', Math.max(0.2, scale).toFixed(4));
  }

  function renderNotes(idx) {
    const note = SPEAKER_NOTES[idx];
    if (!note) return;
    notesTitle.textContent = note.title;
    notesDuration.textContent = note.duration;
    notesList.innerHTML = note.points.map((p) => `<li>${p}</li>`).join('');
  }

  function buildGrid() {
    gridCards.innerHTML = slides
      .map((slide, idx) => {
        const num = String(idx + 1).padStart(2, '0');
        const pillar = slide.getAttribute('data-pillar') || 'DECK';
        const title = slide.getAttribute('data-title') || `Slide ${num}`;
        const sub = slide.getAttribute('data-summary') || '';
        return `
          <div class="grid-card ${idx === currentIndex ? 'current' : ''}" data-jump="${idx}">
            <div class="gc-num"><span>${num} / ${String(totalSlides).padStart(2, '0')}</span><span>${pillar}</span></div>
            <div class="gc-title">${title}</div>
            <div class="gc-sub">${sub}</div>
          </div>
        `;
      })
      .join('');

    gridCards.querySelectorAll('[data-jump]').forEach((card) => {
      card.addEventListener('click', () => {
        goTo(Number(card.getAttribute('data-jump')));
        toggleGrid(false);
      });
    });
  }

  function goTo(index, updateHash = true) {
    const clamped = Math.max(0, Math.min(totalSlides - 1, index));
    currentIndex = clamped;
    slides.forEach((s, i) => s.classList.toggle('is-active', i === clamped));
    if (hudCounter) {
      hudCounter.textContent = `${String(clamped + 1).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}`;
    }
    renderNotes(clamped);
    if (document.body.classList.contains('grid-open')) {
      buildGrid();
    }
    if (updateHash) {
      const targetHash = `#slide-${String(clamped + 1).padStart(2, '0')}`;
      if (window.location.hash !== targetHash) {
        history.replaceState(null, '', targetHash);
      }
    }
  }

  function toggleNotes(force) {
    const next = typeof force === 'boolean' ? force : !document.body.classList.contains('notes-open');
    document.body.classList.toggle('notes-open', next);
    btnNotes?.classList.toggle('active', next);
    setTimeout(updateScale, 30);
    setTimeout(updateScale, 300);
  }

  function toggleGrid(force) {
    const next = typeof force === 'boolean' ? force : !document.body.classList.contains('grid-open');
    document.body.classList.toggle('grid-open', next);
    btnGrid?.classList.toggle('active', next);
    if (next) buildGrid();
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function readInitialHash() {
    const m = window.location.hash.match(/slide-(\d+)/i);
    if (m) {
      const parsed = parseInt(m[1], 10) - 1;
      if (!Number.isNaN(parsed)) return parsed;
    }
    return 0;
  }

  /* ------------------------------------------------------------------------
     5. EVENT BINDINGS
     ------------------------------------------------------------------------ */
  document.getElementById('btn-prev')?.addEventListener('click', () => goTo(currentIndex - 1));
  document.getElementById('btn-next')?.addEventListener('click', () => goTo(currentIndex + 1));
  btnNotes?.addEventListener('click', () => toggleNotes());
  document.getElementById('btn-notes-close')?.addEventListener('click', () => toggleNotes(false));
  btnGrid?.addEventListener('click', () => toggleGrid());
  document.getElementById('btn-grid-close')?.addEventListener('click', () => toggleGrid(false));
  document.getElementById('btn-fs')?.addEventListener('click', toggleFullscreen);
  document.getElementById('btn-print')?.addEventListener('click', () => window.print());

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.key) {
      case 'ArrowRight':
      case 'PageDown':
      case ' ':
        e.preventDefault();
        if (document.body.classList.contains('grid-open')) return;
        goTo(currentIndex + 1);
        break;
      case 'ArrowLeft':
      case 'PageUp':
      case 'Backspace':
        e.preventDefault();
        if (document.body.classList.contains('grid-open')) return;
        goTo(currentIndex - 1);
        break;
      case 'Home':
        e.preventDefault();
        goTo(0);
        break;
      case 'End':
        e.preventDefault();
        goTo(totalSlides - 1);
        break;
      case 'n':
      case 'N':
        e.preventDefault();
        toggleNotes();
        break;
      case 'g':
      case 'G':
        e.preventDefault();
        toggleGrid();
        break;
      case 'f':
      case 'F':
        e.preventDefault();
        toggleFullscreen();
        break;
      case 'p':
      case 'P':
        e.preventDefault();
        window.print();
        break;
      case 'Escape':
        toggleGrid(false);
        toggleNotes(false);
        break;
      default:
        break;
    }
  });

  window.addEventListener('resize', updateScale);
  window.addEventListener('hashchange', () => goTo(readInitialHash(), false));

  // Touch swipe support for mobile/tablet review
  let touchStartX = null;
  window.addEventListener('touchstart', (e) => {
    touchStartX = e.touches[0]?.clientX ?? null;
  });
  window.addEventListener('touchend', (e) => {
    if (touchStartX === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? touchStartX) - touchStartX;
    touchStartX = null;
    if (Math.abs(dx) > 55) {
      goTo(currentIndex + (dx < 0 ? 1 : -1));
    }
  });

  // Boot
  hydratePixelCrosses();
  hydrateWireframes();
  updateScale();
  goTo(readInitialHash(), false);

  // Expose helper for Playwright screenshot/PDF tooling
  window.__ANTFLOW_DECK__ = { goTo, totalSlides };
})();
