/* ==========================================================================
   ANTFLOW v8.0 — MONOCHROME PITCH DECK CONTROLLER & PROCEDURAL VECTOR ENGINE
   ========================================================================== */

(() => {
  const SLIDE_W = 1600;
  const SLIDE_H = 900;

  /* ------------------------------------------------------------------------
     1. VIETNAMESE SPEAKER NOTES (SYNCHRONIZED 1:1 WITH 10 ENGLISH SLIDES)
     ------------------------------------------------------------------------ */
  const SPEAKER_NOTES = [
    {
      title: '01 · ANTFLOW — THE 24/7 AI SECURITY WORKFORCE',
      duration: '~20 giây · Mở màn tạo hook & Định vị',
      points: [
        '<strong>Câu mở hook:</strong> Khi một lỗ hổng nghiêm trọng xuất hiện trong hệ thống thanh toán, trung bình đội kỹ sư mất hơn <strong>6 tuần</strong> để vá xong — nhưng không một CISO nào dám để AI chưa kiểm chứng tự sửa Production.',
        'Đó là lý do nhóm em xây dựng <strong>AntFlow (v8.0)</strong> — <strong>Đội ngũ Nhân viên An ninh Số trực 24/7</strong>, đưa ca xử lý từ lúc tái hiện khai thác thật đến bản vá đã qua kiểm chứng trong <strong>vài phút thay vì hàng tuần</strong> — và <strong>con người luôn là người phê duyệt cuối cùng</strong>.'
      ]
    },
    {
      title: '02 · VIETNAM\'S FINTECH EXPOSURE GAP',
      duration: '~45 giây · Số liệu báo chí uy tín Việt Nam & Thông tư 77',
      points: [
        'Bức tranh thực tế tại Việt Nam qua báo cáo chính thống trên <strong>Tuổi Trẻ, VnExpress và Báo Điện tử Chính phủ</strong>:',
        '<strong>Hiệp hội An ninh mạng Quốc gia (NCA — Tuổi Trẻ):</strong> năm 2024 có hơn <strong>659.000 vụ tấn công mạng</strong>, <strong>46,15%</strong> tổ chức từng bị tấn công ít nhất 1 lần (cứ <strong>100</strong> tổ chức có <strong>46</strong> tổ chức bị đánh; APT <strong>26,14%</strong>, Ransomware <strong>14,6%</strong>).',
        '<strong>Viettel Cyber Security (VnExpress):</strong> năm 2024, ngành <strong>Tài chính – Ngân hàng</strong> là mục tiêu số 1, đỉnh điểm chiếm tới <strong>71%</strong> tổng số vụ tấn công.',
        '<strong>NCA & Bộ Công an (VnExpress / Báo Chính phủ):</strong> thiệt hại lừa đảo trực tuyến 2024 ước <strong>18.900 tỷ VND</strong> (<strong>1/220</strong> người dùng smartphone) và gần <strong>40.000 tỷ VND</strong> giai đoạn 2020–2025.',
        '<strong>Pháp lý & vận hành:</strong> <strong>Thông tư 77/2025/TT-NHNN</strong> (hiệu lực <strong>01/03/2026</strong>, sửa đổi TT 50/2024) yêu cầu đánh giá mỗi <strong>3 tháng</strong> và <strong>kịp thời chặn giao dịch rủi ro</strong>, song hành Nghị định <strong>13/2023/NĐ-CP</strong> — trong khi AI chưa kiểm chứng không được phép chạm Production.'
      ]
    },
    {
      title: '03 · HOW OUR AGENTS WORK',
      duration: '~55 giây · Tấn công → Chứng minh → Sửa → Con người duyệt',
      points: [
        '<strong>1 · Tín hiệu:</strong> hệ thống bắt đầu khi có CVE mới, khi chạy code audit (thủ công hoặc hằng đêm), hoặc khi thấy traffic bất thường.',
        '<strong>2 · Red Team tấn công:</strong> Red Team lead đọc hiểu ứng dụng, lên kế hoạch và chia việc; các hunter agent mỗi con thử một kiểu tấn công thật trên bản sao riêng của hệ thống, không có internet.',
        '<strong>3 · Judge kiểm chứng:</strong> Judge agent chạy lại từng cuộc tấn công trên một bản sao mới. Không tái hiện được thì loại, nên chỉ lỗi thật mới đi tiếp.',
        '<strong>4 · Blue Team sửa:</strong> Blue Team tìm nguyên nhân và viết bản vá. Bản vá chỉ qua khi test của repo vẫn chạy và chính cuộc tấn công cũ không còn hiệu quả; nếu không, Blue Team sửa lại.',
        '<strong>5 · Con người quyết định:</strong> kết quả là một Draft PR trên GitHub. Kỹ sư review và merge; AI không bao giờ tự merge. Thanh dưới cùng là luật an toàn áp cho mọi agent.'
      ]
    },
    {
      title: '04 · INSIDE THE AGENT HARNESS',
      duration: '~50 giây · Vòng lặp chuẩn & 5 cơ chế kỷ luật cho 22 agent',
      points: [
        'Cả <strong>4 team (22 agent)</strong> chạy chung một vòng lặp <strong>Think → Act → Observe</strong> cho tới khi nộp kết quả.',
        '<strong>5 cơ chế bọc ngoài:</strong> (1) mỗi pha chỉ mở đúng tool cần thiết; (2) cổng quyền mặc định cấm trong sandbox cắt mạng; (3) bộ nhớ ngắn giữ <strong>5</strong> kết quả gần nhất; (4) lặp thao tác giống nhau <strong>2</strong> lần thì nhắc, <strong>3</strong> lần thì dừng; (5) <strong>2 bước cuối</strong> chỉ mở tool nộp kết quả.',
        '<strong>Ví dụ Blue Team <code>patch-author</code>:</strong> pha <code>1 · LOCALIZE</code> chỉ đọc code & graph; pha <code>2 · PATCH & VERIFY</code> mới sửa trong worktree và chạy kiểm tra sandbox; <code>LAST 2 STEPS</code> bắt buộc submit.',
        '<strong>Khác Claude Code / Codex CLI:</strong> hai công cụ đó trao tự do cho <em>một</em> model có developer ngồi cạnh. AntFlow chạy <strong>4 team tự động không người trông</strong> nên mọi pha, quyền gọi tool và dấu vết đều được khóa bằng code.'
      ]
    },
    {
      title: '05 · FROM FLEET MAP TO EVERY ROUTE',
      duration: '~40 giây · Knowledge Graph 2 tầng (0 LLM token)',
      points: [
        'Ảnh chụp thật từ màn hình <strong>Fleet Knowledge Graph</strong> trên hệ 3 service <strong>PayMesh</strong>, dựng từ phân tích tĩnh với <strong>0 LLM token</strong>.',
        '<strong>Tầng L1 (trên):</strong> nối <strong>3 service</strong> (<code>edge</code>, <code>hub</code>, <code>ledger</code>) qua <strong>5 liên kết liên dịch vụ</strong> (<code>HTTP · Kafka · MQ</code>) và chỉ ra <strong>25 đường tấn công xuyên service</strong>, gắn cờ sớm <code>consumer unguarded</code>.',
        '<strong>Tầng L2 (dưới):</strong> bấm vào <code>e2e-paymesh-edge</code> để xem chuỗi <code>ENTRYPOINTS → AUTH GUARDS → SINKS & STORES → PEER CHANNELS</code> qua <strong>35 file, 24 entrypoint và 65 điểm nhạy cảm</strong> (<code>16 edge · 13 hub · 36 ledger</code>).'
      ]
    },
    {
      title: '06 · LIVE E2E & VERIFICATION EVIDENCE',
      duration: '~45 giây · Kiểm chứng thực tế bằng PayMesh E2E',
      points: [
        'Số liệu từ một lần chạy PayMesh E2E thật (không dùng benchmark giả lập):',
        '<strong>PayMesh 3-Service Audit (<code>camp_9b067e4f</code>):</strong> trong 8 candidate, <code>arbiter-judge</code> xác nhận <strong>5/8 ca Confirmed (HIGH)</strong> (gồm chuỗi <code>hub → edge</code> đầu độc AI copilot), <strong>2 ca Rejected</strong> bằng control và <strong>1 ca In review</strong> (<code>$14.74</code>).'
      ]
    },
    {
      title: '07 · PROOF BEFORE APPROVAL',
      duration: '~45 giây · Bằng chứng §9 & Security Gatekeeper (inc_d85fc4b4)',
      points: [
        'Ảnh chụp thật màn hình kiểm chứng ca <strong><code>inc_d85fc4b4</code></strong> (lỗi ghi đè MCP manifest không xác thực trên <code>e2e-paymesh-hub</code>):',
        '<strong>3 / 3 bước §9 PASS:</strong> test của repo chạy đạt (<code>1/1</code>), <code>arbiter-judge</code> (<code>js_07f88d97</code>) xác nhận <code>fixed</code>, và khớp <code>diffSha256 f641f4a70bd1</code>.',
        '<strong>8 / 8 biến thể & Gatekeeper:</strong> <code>patch-breaker</code> không vượt được bản vá, nhưng <strong>Security Gatekeeper</strong> gắn cờ <strong><code>BLOCK_RECOMMENDED</code></strong> (Autonomy Level 3) vì phát hiện dùng chung HMAC secret cho toàn service.',
        'Mỗi lỗ hổng nằm trong <strong>1 Git worktree độc lập</strong> (<code>antflow/fix-104f2c2b</code>) và <strong>1 Draft PR</strong> khóa bởi <code>diffSha256</code> dùng 1 lần — AI <strong>không bao giờ tự merge hay deploy</strong>.'
      ]
    },
    {
      title: '08 · NOT A PROMPT. A RUN YOU CAN AUDIT.',
      duration: '~50 giây · Audit Log ca inc_d85fc4b4 (7m 24s)',
      points: [
        'Nhật ký thật từ đầu tới cuối ca <strong><code>inc_d85fc4b4</code></strong> (ngày 01/12/2026) — khép kín trong <strong>7 phút 24 giây</strong> (so với trung vị <strong>43 ngày</strong> Verizon DBIR), chi phí patch <strong>$2.36</strong> qua 30 sandbox run:',
        '<strong>01 · CODE:</strong> dựng Fleet Graph <code>3 service · 24 entrypoint · 65 sink · 25 attack path</code> (<strong>0 LLM token</strong>).',
        '<strong>02–03 · RED TEAM & ARBITER:</strong> audit <code>camp_9b067e4f</code> (<code>160/160</code> steps), judge tái hiện PoC + control trên Docker sạch → <strong>5 Confirmed (HIGH)</strong>, 2 Rejected, 1 In review.',
        '<strong>04–05 · BLUE TEAM & KIỂM CHỨNG:</strong> đề xuất rule Shield, vá <code>paymesh-partner-hub</code> trên <code>antflow/fix-104f2c2b</code> + 2 regression test; giữ vững <strong>8/8 biến thể</strong>, đạt <strong>3/3 §9</strong>, Gatekeeper báo <code>BLOCK_RECOMMENDED</code>.',
        '<strong>06 · HUMAN:</strong> dừng tại hàng đợi duyệt Draft PR (<code>fp 2b4d9f4ef201</code>). AI đề xuất, code & trọng tài kiểm chứng, con người quyết định.'
      ]
    },
    {
      title: '09 · HUMAN-CENTERED 3D SOC CAMPUS',
      duration: '~40 giây · Không gian làm việc tương lai Người – AI',
      points: [
        '<strong>4 team AI (Red, Arbiter, Blue, Threat Intel — 22 agent)</strong> dùng chung một harness chuẩn hóa, phân quyền tối thiểu theo từng team.',
        '<strong>Khuôn viên SOC 3D</strong> và <strong>SOC War Room 1 chiều</strong> giúp quan sát trực quan luồng xử lý sự cố theo thời gian thực mà vẫn cách ly hoàn toàn ngữ cảnh giữa Red và Blue.',
        'Con người giữ trọn vẹn <strong>3 quyết định vận hành:</strong> <code>1. Approve Shield</code> · <code>2. Merge PR</code> · <code>3. Attest Deploy</code>.'
      ]
    },
    {
      title: '10 · WHERE ANTFLOW FITS',
      duration: '~35 giây · Định vị, giới hạn trung thực & chuyển sang Live Demo',
      points: [
        '<strong>5 cột giá trị:</strong> <code>DETECT · PROVE · FIX · CONTAIN · GOVERN</code>. SAST/SCA dừng ở cảnh báo thô; AI Autofix tự chấm bài mình; CRS/Pentest dừng ở finding/patch mà thiếu bảo vệ runtime.',
        '<strong>AntFlow phủ cả chuỗi bàn giao:</strong> tín hiệu → exploit chứng minh trong sandbox → khiên tạm thời → bản vá qua kiểm chứng → PR chờ người duyệt.',
        '<strong>Giới hạn trung thực:</strong> bổ trợ chứ không thay thế scanner sẵn có; luôn dừng ở cổng duyệt người (không tự merge/deploy); sandbox hiện hỗ trợ <strong>Node.js/TS & Python</strong>.',
        'Câu chuyển: <em>"Sau đây nhóm em xin chuyển sang phần demo trực tiếp trên hệ thống."</em>'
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
