export const VIDEO_STYLE_CATEGORIES = [
  "Illustration",
  "Print & Surface",
  "Shapes & Typography",
  "Film & Motion",
  "3D Worlds",
  "Data & Places",
  "Screens & Interfaces",
  "Light & Signal",
  "Documentary",
  "Characters & Panels",
  "Handmade Materials",
  "Science & Instruments",
  "Retro Play",
  "Product & Space",
  "Abstract Motion"
] as const;

export const VIDEO_STYLES = [
  {
    "id": "sunlit-gouache",
    "name": "Sunlit Gouache",
    "category": "Illustration",
    "look": "Opaque painted shapes, soft pigment edges, and a warm afternoon palette."
  },
  {
    "id": "ink-and-wash",
    "name": "Ink & Wash",
    "category": "Illustration",
    "look": "Confident dark contours softened by translucent pools of color and open paper."
  },
  {
    "id": "colored-pencil-atlas",
    "name": "Colored Pencil Atlas",
    "category": "Illustration",
    "look": "Layered pencil grain, careful cross-tones, and annotated natural-history compositions."
  },
  {
    "id": "cutout-fable",
    "name": "Cutout Fable",
    "category": "Illustration",
    "look": "Flat illustrated figures with slight paper depth and expressive, economical movement."
  },
  {
    "id": "pastel-dreamscape",
    "name": "Pastel Dreamscape",
    "category": "Illustration",
    "look": "Powdery color fields, soft silhouettes, and gentle transitions with a dreamlike pace."
  },
  {
    "id": "botanical-study",
    "name": "Botanical Study",
    "category": "Illustration",
    "look": "Precise leaves and blossoms arranged like a contemporary field guide."
  },
  {
    "id": "bold-marker-notes",
    "name": "Bold Marker Notes",
    "category": "Illustration",
    "look": "Broad marker strokes, energetic underlines, and clear hand-drawn annotations."
  },
  {
    "id": "two-ink-rhythm",
    "name": "Two-Ink Rhythm",
    "category": "Print & Surface",
    "look": "Two saturated inks, visible registration shifts, and rhythmic paper texture."
  },
  {
    "id": "midnight-woodgrain",
    "name": "Midnight Woodgrain",
    "category": "Print & Surface",
    "look": "Carved dark lines, tactile grain, and bright shapes emerging from a deep field."
  },
  {
    "id": "sun-faded-poster",
    "name": "Sun-Faded Poster",
    "category": "Print & Surface",
    "look": "Weathered pigment, large simple forms, and the softened contrast of an old wall poster."
  },
  {
    "id": "foil-and-paper",
    "name": "Foil & Paper",
    "category": "Print & Surface",
    "look": "Matte paper layers punctuated by restrained metallic highlights."
  },
  {
    "id": "newsprint-collage",
    "name": "Newsprint Collage",
    "category": "Print & Surface",
    "look": "Torn monochrome clippings, oversized type, and vivid editorial accent shapes."
  },
  {
    "id": "grainy-monotype",
    "name": "Grainy Monotype",
    "category": "Print & Surface",
    "look": "Imperfect one-off ink impressions with expressive smudges and layered transparencies."
  },
  {
    "id": "modular-grid",
    "name": "Modular Grid",
    "category": "Shapes & Typography",
    "look": "Precise columns, measured spacing, and small geometric accents that guide the eye."
  },
  {
    "id": "kinetic-wordmarks",
    "name": "Kinetic Wordmarks",
    "category": "Shapes & Typography",
    "look": "Expressive lettering moves, scales, and recomposes in time with the message."
  },
  {
    "id": "paper-cut-geometry",
    "name": "Paper-Cut Geometry",
    "category": "Shapes & Typography",
    "look": "Clean geometric layers with handmade edges, shallow shadows, and bold color blocking."
  },
  {
    "id": "monoline-symbols",
    "name": "Monoline Symbols",
    "category": "Shapes & Typography",
    "look": "A single consistent stroke draws clear symbols, paths, and compact visual explanations."
  },
  {
    "id": "soft-geometry",
    "name": "Soft Geometry",
    "category": "Shapes & Typography",
    "look": "Rounded forms and elastic transitions create a friendly, polished visual language."
  },
  {
    "id": "stencil-headlines",
    "name": "Stencil Headlines",
    "category": "Shapes & Typography",
    "look": "Large cut-through lettering, hard-edged blocks, and purposeful negative space."
  },
  {
    "id": "type-on-a-path",
    "name": "Type on a Path",
    "category": "Shapes & Typography",
    "look": "Labels travel along curves and diagrams, making movement carry the explanation."
  },
  {
    "id": "analog-memory",
    "name": "Analog Memory",
    "category": "Film & Motion",
    "look": "Subtle gate weave, soft highlights, and restrained grain evoke a personal archive."
  },
  {
    "id": "slow-shutter-city",
    "name": "Slow-Shutter City",
    "category": "Film & Motion",
    "look": "Long luminous trails and layered silhouettes turn urban motion into flowing ribbons."
  },
  {
    "id": "silent-era-comedy",
    "name": "Silent-Era Comedy",
    "category": "Film & Motion",
    "look": "Playful staging, expressive title cards, and brisk visual timing in monochrome."
  },
  {
    "id": "miniature-documentary",
    "name": "Miniature Documentary",
    "category": "Film & Motion",
    "look": "Compact scenes, carefully framed details, and measured camera moves tell a grounded story."
  },
  {
    "id": "one-take-blueprint",
    "name": "One-Take Blueprint",
    "category": "Film & Motion",
    "look": "A continuous camera journey through an evolving technical drawing."
  },
  {
    "id": "tape-deck-diary",
    "name": "Tape-Deck Diary",
    "category": "Film & Motion",
    "look": "Cassette-era textures, chapter-like intertitles, and gently imperfect transitions."
  },
  {
    "id": "claylight-studio",
    "name": "Claylight Studio",
    "category": "3D Worlds",
    "look": "Soft sculpted forms with warm studio lighting and a handmade miniature feel."
  },
  {
    "id": "folded-paper-city",
    "name": "Folded-Paper City",
    "category": "3D Worlds",
    "look": "Architectural scenes built from folded planes, crisp creases, and gentle shadows."
  },
  {
    "id": "glass-orbit",
    "name": "Glass Orbit",
    "category": "3D Worlds",
    "look": "Translucent objects rotate through controlled reflections and colored rim light."
  },
  {
    "id": "tiny-workshop",
    "name": "Tiny Workshop",
    "category": "3D Worlds",
    "look": "A miniature maker’s bench, tiny tools, and close-up material details."
  },
  {
    "id": "soft-block-landscape",
    "name": "Soft-Block Landscape",
    "category": "3D Worlds",
    "look": "Rounded low-detail terrain and simple characters create a welcoming world."
  },
  {
    "id": "floating-architecture",
    "name": "Floating Architecture",
    "category": "3D Worlds",
    "look": "Clean structural volumes drift apart to reveal how each component relates."
  },
  {
    "id": "lightweight-wireworld",
    "name": "Lightweight Wireworld",
    "category": "3D Worlds",
    "look": "Thin luminous contours describe objects in a spacious, dark three-dimensional scene."
  },
  {
    "id": "data-garden",
    "name": "Data Garden",
    "category": "Data & Places",
    "look": "Numbers grow into branching forms, with clear labels and a calm, organic rhythm."
  },
  {
    "id": "island-contours",
    "name": "Island Contours",
    "category": "Data & Places",
    "look": "Layered elevation lines and restrained sea colors reveal terrain and location."
  },
  {
    "id": "transit-story",
    "name": "Transit Story",
    "category": "Data & Places",
    "look": "Routes illuminate one at a time as stations and travel facts enter the frame."
  },
  {
    "id": "moving-statistics",
    "name": "Moving Statistics",
    "category": "Data & Places",
    "look": "Simple charts transform smoothly while keeping units, scales, and comparisons legible."
  },
  {
    "id": "city-from-above",
    "name": "City from Above",
    "category": "Data & Places",
    "look": "Aerial blocks, street traces, and highlighted districts build a readable city overview."
  },
  {
    "id": "route-and-landmark",
    "name": "Route & Landmark",
    "category": "Data & Places",
    "look": "A clear journey line connects a few memorable places with concise captions."
  },
  {
    "id": "glass-dashboard",
    "name": "Glass Dashboard",
    "category": "Screens & Interfaces",
    "look": "Layered translucent panels, crisp indicators, and calm product-demo pacing."
  },
  {
    "id": "terminal-noir",
    "name": "Terminal Noir",
    "category": "Screens & Interfaces",
    "look": "Sparse phosphor text and deliberate cursor movement against deep charcoal."
  },
  {
    "id": "paper-interface",
    "name": "Paper Interface",
    "category": "Screens & Interfaces",
    "look": "UI elements appear as tangible cards, tabs, and controls on a bright tabletop."
  },
  {
    "id": "floating-widgets",
    "name": "Floating Widgets",
    "category": "Screens & Interfaces",
    "look": "Compact interface panels orbit a central subject while key actions stay prominent."
  },
  {
    "id": "product-tour-cards",
    "name": "Product Tour Cards",
    "category": "Screens & Interfaces",
    "look": "Sequential feature cards, clean hierarchy, and guided transitions explain a product."
  },
  {
    "id": "signal-dashboard",
    "name": "Signal Dashboard",
    "category": "Screens & Interfaces",
    "look": "Live-looking graphs and status lights organize complex information into a clear sequence."
  },
  {
    "id": "neon-thread",
    "name": "Neon Thread",
    "category": "Light & Signal",
    "look": "A continuous bright line draws objects and connections through a dark environment."
  },
  {
    "id": "prism-drift",
    "name": "Prism Drift",
    "category": "Light & Signal",
    "look": "Prismatic color bands slide across simple forms with restrained luminous bloom."
  },
  {
    "id": "electric-blueprint",
    "name": "Electric Blueprint",
    "category": "Light & Signal",
    "look": "Glowing technical paths trace a structure over a deep blue field."
  },
  {
    "id": "firefly-orchestra",
    "name": "Firefly Orchestra",
    "category": "Light & Signal",
    "look": "Small points of light gather, pulse, and separate in coordinated patterns."
  },
  {
    "id": "laser-sculpture",
    "name": "Laser Sculpture",
    "category": "Light & Signal",
    "look": "Bright beams outline a changing object in a spacious dark room."
  },
  {
    "id": "aurora-ribbons",
    "name": "Aurora Ribbons",
    "category": "Light & Signal",
    "look": "Slow luminous veils bend across the frame behind crisp foreground information."
  },
  {
    "id": "oscillating-signal",
    "name": "Oscillating Signal",
    "category": "Light & Signal",
    "look": "A live waveform becomes a visual rhythm, with labels anchored to meaningful changes."
  },
  {
    "id": "archive-table",
    "name": "Archive Table",
    "category": "Documentary",
    "look": "Documents, photographs, and notes are revealed as if arranged for a careful investigation."
  },
  {
    "id": "caption-led-report",
    "name": "Caption-Led Report",
    "category": "Documentary",
    "look": "Strong subtitles and factual callouts carry a concise, evidence-first visual report."
  },
  {
    "id": "broadcast-mosaic",
    "name": "Broadcast Mosaic",
    "category": "Documentary",
    "look": "Multiple source windows, location labels, and clear editorial transitions create a news package."
  },
  {
    "id": "evidence-timeline",
    "name": "Evidence Timeline",
    "category": "Documentary",
    "look": "A chronological line connects sourced facts, dates, and visual evidence."
  },
  {
    "id": "field-notes-film",
    "name": "Field Notes Film",
    "category": "Documentary",
    "look": "Observational framing, handwritten annotations, and quiet pauses suggest on-location research."
  },
  {
    "id": "split-screen-compare",
    "name": "Split-Screen Compare",
    "category": "Documentary",
    "look": "Two synchronized views make changes and contrasts easy to inspect."
  },
  {
    "id": "headline-investigation",
    "name": "Headline Investigation",
    "category": "Documentary",
    "look": "Oversized headlines, source excerpts, and measured reveals build a clear argument."
  },
  {
    "id": "panel-to-panel",
    "name": "Panel to Panel",
    "category": "Characters & Panels",
    "look": "A story unfolds through varied comic panels, with camera-like moves between beats."
  },
  {
    "id": "expressive-silhouettes",
    "name": "Expressive Silhouettes",
    "category": "Characters & Panels",
    "look": "Readable character poses and strong shadows carry emotion with minimal detail."
  },
  {
    "id": "rubber-limb-revue",
    "name": "Rubber-Limb Revue",
    "category": "Characters & Panels",
    "look": "Elastic limbs, squash-and-stretch movement, and cheerful stage-like compositions."
  },
  {
    "id": "cel-shift-adventure",
    "name": "Cel-Shift Adventure",
    "category": "Characters & Panels",
    "look": "Bold character poses, layered painted backgrounds, and energetic scene changes."
  },
  {
    "id": "speech-bubble-stage",
    "name": "Speech-Bubble Stage",
    "category": "Characters & Panels",
    "look": "Dialogue bubbles and expressive figures share a theatrical, uncluttered frame."
  },
  {
    "id": "storybook-ensemble",
    "name": "Storybook Ensemble",
    "category": "Characters & Panels",
    "look": "A small recurring cast moves through richly composed illustrated scenes."
  },
  {
    "id": "character-turntable",
    "name": "Character Turntable",
    "category": "Characters & Panels",
    "look": "A character rotates through a few clear poses with labels and personality notes."
  },
  {
    "id": "stitched-landscape",
    "name": "Stitched Landscape",
    "category": "Handmade Materials",
    "look": "Felt-like forms, visible seams, and fabric layers create a cozy crafted world."
  },
  {
    "id": "woven-shadow-stage",
    "name": "Woven Shadow Stage",
    "category": "Handmade Materials",
    "look": "Cut silhouettes and layered screens create a theatrical play of depth and light."
  },
  {
    "id": "ceramic-color-blocks",
    "name": "Ceramic Color Blocks",
    "category": "Handmade Materials",
    "look": "Glazed surfaces, rounded edges, and soft contact shadows give graphic forms a ceramic feel."
  },
  {
    "id": "ribbon-construction",
    "name": "Ribbon Construction",
    "category": "Handmade Materials",
    "look": "Long colored ribbons fold and loop into symbols, objects, and transitions."
  },
  {
    "id": "pressed-flower-pages",
    "name": "Pressed-Flower Pages",
    "category": "Handmade Materials",
    "look": "Pressed botanical specimens sit between translucent pages with delicate labels."
  },
  {
    "id": "carved-softwood",
    "name": "Carved Softwood",
    "category": "Handmade Materials",
    "look": "Rounded carved marks, visible fibers, and warm natural tones shape each scene."
  },
  {
    "id": "microscope-window",
    "name": "Microscope Window",
    "category": "Science & Instruments",
    "look": "Circular instrument views reveal fine structure with scale markers and careful labels."
  },
  {
    "id": "thermal-spectrum",
    "name": "Thermal Spectrum",
    "category": "Science & Instruments",
    "look": "Heat-like color bands isolate meaningful regions while preserving a clear legend."
  },
  {
    "id": "mechanism-reveal",
    "name": "Mechanism Reveal",
    "category": "Science & Instruments",
    "look": "A clean assembly separates into parts, then reconnects to explain how it works."
  },
  {
    "id": "sky-survey",
    "name": "Sky Survey",
    "category": "Science & Instruments",
    "look": "Star maps, measured overlays, and subtle tracking marks guide a space-focused story."
  },
  {
    "id": "lab-notebook-motion",
    "name": "Lab Notebook Motion",
    "category": "Science & Instruments",
    "look": "Diagrams, observations, and result marks build across a neat research notebook."
  },
  {
    "id": "radar-room",
    "name": "Radar Room",
    "category": "Science & Instruments",
    "look": "Sweeping scans and focused callouts reveal signals without implying unsupported data."
  },
  {
    "id": "xray-blueprint",
    "name": "X-Ray Blueprint",
    "category": "Science & Instruments",
    "look": "Layered cutaway views expose internal structure through precise, color-coded outlines."
  },
  {
    "id": "handheld-quest",
    "name": "Handheld Quest",
    "category": "Retro Play",
    "look": "A compact pixel grid, small palette, and map-like scene changes evoke portable adventures."
  },
  {
    "id": "arcade-scoreline",
    "name": "Arcade Scoreline",
    "category": "Retro Play",
    "look": "Large score digits and playful challenge markers punctuate quick visual beats."
  },
  {
    "id": "low-poly-expedition",
    "name": "Low-Poly Expedition",
    "category": "Retro Play",
    "look": "Angular terrain and simplified landmarks frame a bright exploratory journey."
  },
  {
    "id": "rhythm-lane",
    "name": "Rhythm Lane",
    "category": "Retro Play",
    "look": "Objects travel through clear timing lanes, syncing visual accents to the beat."
  },
  {
    "id": "quest-map-unfold",
    "name": "Quest Map Unfold",
    "category": "Retro Play",
    "look": "A folded map opens into routes, objectives, and illustrated points of interest."
  },
  {
    "id": "voxel-garden",
    "name": "Voxel Garden",
    "category": "Retro Play",
    "look": "Block-built plants and structures grow in a tidy, colorful miniature landscape."
  },
  {
    "id": "hero-product-orbit",
    "name": "Hero Product Orbit",
    "category": "Product & Space",
    "look": "A product stays central as concise feature callouts orbit in a clean studio scene."
  },
  {
    "id": "exploded-product-story",
    "name": "Exploded Product Story",
    "category": "Product & Space",
    "look": "Parts move apart in a controlled sequence, with each component clearly identified."
  },
  {
    "id": "softbox-showcase",
    "name": "Softbox Showcase",
    "category": "Product & Space",
    "look": "Large soft highlights, grounded shadows, and deliberate rotations present the subject."
  },
  {
    "id": "architectural-cutaway",
    "name": "Architectural Cutaway",
    "category": "Product & Space",
    "look": "A building slice reveals rooms and circulation with a restrained architectural palette."
  },
  {
    "id": "tabletop-journey",
    "name": "Tabletop Journey",
    "category": "Product & Space",
    "look": "A top-down tabletop becomes a miniature stage for objects, labels, and route changes."
  },
  {
    "id": "material-closeup",
    "name": "Material Close-Up",
    "category": "Product & Space",
    "look": "Macro crops and controlled light reveal texture, finish, and small construction details."
  },
  {
    "id": "spatial-assembly",
    "name": "Spatial Assembly",
    "category": "Product & Space",
    "look": "Components travel along simple paths and settle into a legible final arrangement."
  },
  {
    "id": "liquid-type",
    "name": "Liquid Type",
    "category": "Abstract Motion",
    "look": "Letterforms stretch and flow like liquid while remaining readable at key moments."
  },
  {
    "id": "orbiting-shapes",
    "name": "Orbiting Shapes",
    "category": "Abstract Motion",
    "look": "A small family of forms follows orbital paths with measured changes in scale and color."
  },
  {
    "id": "magnetic-particles",
    "name": "Magnetic Particles",
    "category": "Abstract Motion",
    "look": "Particles gather into meaningful forms, then disperse into controlled motion."
  },
  {
    "id": "elastic-color-fields",
    "name": "Elastic Color Fields",
    "category": "Abstract Motion",
    "look": "Soft color regions bend and merge behind a stable, legible information layer."
  },
  {
    "id": "folding-dimensions",
    "name": "Folding Dimensions",
    "category": "Abstract Motion",
    "look": "Planes hinge and fold to transform one scene into another without a hard cut."
  },
  {
    "id": "echoing-contours",
    "name": "Echoing Contours",
    "category": "Abstract Motion",
    "look": "Repeated outlines lag behind moving forms to create a clear sense of energy and direction."
  },
  {
    "id": "chromatic-pendulum",
    "name": "Chromatic Pendulum",
    "category": "Abstract Motion",
    "look": "Measured swinging motion carries shifting color and a calm, repeatable visual rhythm."
  }
,
  {"id": "motion-pack-paper-cut", "name": "Cắt giấy", "category": "Motion Pack", "sourceGroup": "motion-pack", "sourceRepo": "ANVEAI/motion-pack", "look": "Lớp giấy cắt có viền thủ công, bóng đổ mỏng và chuyển cảnh bằng cách trượt hoặc xếp lớp."},
  {"id": "motion-pack-soft-clay", "name": "Đất nặn mềm", "category": "Motion Pack", "sourceGroup": "motion-pack", "sourceRepo": "ANVEAI/motion-pack", "look": "Hình đất nặn có dấu tay nhẹ, bảng màu ấm, chuyển động nén giãn và sân khấu mô hình nhỏ."},
  {"id": "motion-pack-documentary-grain", "name": "Phim tài liệu hạt phim", "category": "Motion Pack", "sourceGroup": "motion-pack", "sourceRepo": "ANVEAI/motion-pack", "look": "Tư liệu, chú thích rõ và hạt phim tiết chế; kể bình tĩnh, ưu tiên dữ kiện và mốc thời gian."},
  {"id": "motion-pack-neon-night", "name": "Đêm neon", "category": "Motion Pack", "sourceGroup": "motion-pack", "sourceRepo": "ANVEAI/motion-pack", "look": "Nền tối, ánh neon có kiểm soát và tương phản rõ; ánh sáng dẫn mắt qua từng ý chính."},
  {"id": "motion-pack-blueprint", "name": "Bản vẽ kỹ thuật", "category": "Motion Pack", "sourceGroup": "motion-pack", "sourceRepo": "ANVEAI/motion-pack", "look": "Nền xanh bản vẽ, nét kỹ thuật và nhãn; từng bộ phận hiện theo thứ tự để giải thích cấu tạo."},
  {"id": "motion-pack-editorial-print", "name": "In ấn biên tập", "category": "Motion Pack", "sourceGroup": "motion-pack", "sourceRepo": "ANVEAI/motion-pack", "look": "Bố cục tạp chí, tiêu đề lớn, mảng màu in và chất liệu giấy; nhịp cắt theo luận điểm."},
  {"id": "open-video-harness-archival-pan-zoom", "name": "Tư liệu lia và phóng", "category": "OpenVideoHarness", "sourceGroup": "open-video-harness", "sourceRepo": "ZLHad/OpenVideoHarness", "look": "Ảnh tư liệu, nhãn nguồn và lia/phóng chậm; mỗi cảnh bổ sung một mảnh thông tin."},
  {"id": "open-video-harness-halftone-comic", "name": "Truyện tranh chấm lưới", "category": "OpenVideoHarness", "sourceGroup": "open-video-harness", "sourceRepo": "ZLHad/OpenVideoHarness", "look": "Chấm halftone, đường viền đậm và khung truyện; chuyển cảnh bằng đổi ô hoặc phóng vào chi tiết."},
  {"id": "open-video-harness-product-keynote", "name": "Giới thiệu sản phẩm sân khấu", "category": "OpenVideoHarness", "sourceGroup": "open-video-harness", "sourceRepo": "ZLHad/OpenVideoHarness", "look": "Sản phẩm làm tâm điểm trên nền sạch; lần lượt nêu lợi ích rồi kết bằng hình sản phẩm."},
  {"id": "open-video-harness-ink-wash", "name": "Mực tàu thủy mặc", "category": "OpenVideoHarness", "sourceGroup": "open-video-harness", "sourceRepo": "ZLHad/OpenVideoHarness", "look": "Nét mực, khoảng giấy thoáng và chuyển động chậm; giữ ít chữ, nhấn vào hình khối chính."},
  {"id": "open-video-harness-pixel-16bit", "name": "Điểm ảnh 16-bit", "category": "OpenVideoHarness", "sourceGroup": "open-video-harness", "sourceRepo": "ZLHad/OpenVideoHarness", "look": "Lưới pixel, bảng màu giới hạn và nhịp giao diện game; dùng bản đồ hoặc màn chơi làm trục kể."},
  {"id": "open-video-harness-visual-investigation", "name": "Điều tra bằng hình ảnh", "category": "OpenVideoHarness", "sourceGroup": "open-video-harness", "sourceRepo": "ZLHad/OpenVideoHarness", "look": "Bằng chứng, mốc thời gian và trích dẫn xếp lớp; đường nối giúp giải thích quan hệ."},
  {"id": "animation-styles-whiteboard", "name": "Bảng trắng vẽ tay", "category": "Animation Styles", "sourceGroup": "animation-styles", "sourceRepo": "deenukhan/animation-styles", "look": "Nét vẽ xuất hiện theo lời giải thích; hình đơn giản, chữ rõ, kết luận được khoanh hoặc gạch chân."},
  {"id": "animation-styles-chalkboard", "name": "Bảng phấn", "category": "Animation Styles", "sourceGroup": "animation-styles", "sourceRepo": "deenukhan/animation-styles", "look": "Nền bảng tối và nét phấn có hạt; sơ đồ vẽ dần, chuyển cảnh bằng xóa hoặc viết tiếp."},
  {"id": "animation-styles-notepad-doodle", "name": "Sổ tay nguệch ngoạc", "category": "Animation Styles", "sourceGroup": "animation-styles", "sourceRepo": "deenukhan/animation-styles", "look": "Giấy ghi chú, doodle và mũi tên; các ý nối tiếp trên cùng mặt giấy như lời giải thích thân mật."},
  {"id": "animation-styles-watercolour", "name": "Hoạt hình màu nước", "category": "Animation Styles", "sourceGroup": "animation-styles", "sourceRepo": "deenukhan/animation-styles", "look": "Mảng màu loang, đường nét nhẹ và chuyển động êm; giữ nhân vật nhất quán qua cảnh."},
  {"id": "animation-styles-urban-sketch", "name": "Phác họa đô thị", "category": "Animation Styles", "sourceGroup": "animation-styles", "sourceRepo": "deenukhan/animation-styles", "look": "Nét ký họa nhanh, màu điểm xuyết và kiến trúc; camera lia như đang quan sát tại chỗ."},
  {"id": "animation-styles-pencil-sketch", "name": "Phác họa chì", "category": "Animation Styles", "sourceGroup": "animation-styles", "sourceRepo": "deenukhan/animation-styles", "look": "Nét chì, bóng gạch và giấy trắng; hình dựng từng nét, hợp chân dung hoặc giải thích ý tưởng."},
  {"id": "art-motion-cave-rock-art", "name": "Tranh hang động", "category": "Art Motion", "sourceGroup": "art-motion", "sourceRepo": "Hostlife22/art-motion", "look": "Sắc đất thô và hình biểu tượng; chuyển cảnh như nét vẽ chạy trên mặt đá."},
  {"id": "art-motion-gothic-gold-manuscript", "name": "Thủ bản vàng Gothic", "category": "Art Motion", "sourceGroup": "art-motion", "sourceRepo": "Hostlife22/art-motion", "look": "Nền tối, viền trang trí và điểm vàng; bố cục trang trọng, chuyển động chậm theo từng khung."},
  {"id": "art-motion-impressionism", "name": "Ấn tượng", "category": "Art Motion", "sourceGroup": "art-motion", "sourceRepo": "Hostlife22/art-motion", "look": "Nét cọ rời và ánh sáng đổi sắc; cảnh chuyển nhẹ như bức tranh đang được tô."},
  {"id": "art-motion-art-nouveau", "name": "Art Nouveau", "category": "Art Motion", "sourceGroup": "art-motion", "sourceRepo": "Hostlife22/art-motion", "look": "Đường cong thực vật, viền trang trí và bố cục áp phích; chuyển động uốn theo đường nét."},
  {"id": "art-motion-cubism", "name": "Lập thể", "category": "Art Motion", "sourceGroup": "art-motion", "sourceRepo": "Hostlife22/art-motion", "look": "Chủ thể chia thành mặt phẳng hình học và nhiều góc nhìn; cảnh tái sắp xếp các mảng hình."},
  {"id": "art-motion-bauhaus", "name": "Bauhaus", "category": "Art Motion", "sourceGroup": "art-motion", "sourceRepo": "Hostlife22/art-motion", "look": "Hình cơ bản, màu giới hạn và lưới bố cục; dùng hình để giải thích, không trang trí thừa."}
] as const;

export const VIDEO_STYLE_GROUPS = [
  { id: "original-99", label: "99 Video Styles gốc", repo: "Bao Studio" },
  { id: "motion-pack", label: "Motion Pack", repo: "ANVEAI/motion-pack" },
  { id: "open-video-harness", label: "OpenVideoHarness", repo: "ZLHad/OpenVideoHarness" },
  { id: "animation-styles", label: "Animation Styles", repo: "deenukhan/animation-styles" },
  { id: "art-motion", label: "Art Motion", repo: "Hostlife22/art-motion" },
] as const;

export function getVideoStyleGroup(style: (typeof VIDEO_STYLES)[number]) { return "sourceGroup" in style ? style.sourceGroup : "original-99"; }
