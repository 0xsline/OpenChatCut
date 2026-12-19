export const drawings: Record<string, string> = {
  globe: '<circle cx="180" cy="180" r="132"/><ellipse cx="180" cy="180" rx="60" ry="132"/><path d="M48 180 H312 M65 115 Q180 150 295 115 M65 245 Q180 210 295 245"/>',
  conversation: '<path d="M42 72 Q42 45 72 45 H260 Q290 45 290 75 V180 Q290 210 260 210 H140 L85 255 V210 H72 Q42 210 42 180 Z"/><path d="M85 95 H245 M85 130 H215 M85 165 H170 M190 250 H280 L315 285 V215"/>',
  people: '<circle cx="110" cy="105" r="42"/><circle cx="250" cy="105" r="42"/><path d="M35 285 V245 Q35 168 110 168 Q185 168 185 245 V285 Z M175 285 V245 Q175 168 250 168 Q325 168 325 245 V285 Z"/>',
  document: '<path d="M72 35 H230 L290 95 V315 H72 Z M230 35 V95 H290 M105 140 H250 M105 180 H250 M105 220 H220 M105 260 H195"/>',
  compass: '<circle cx="180" cy="180" r="130"/><path d="M180 65 L218 180 L180 295 L142 180 Z M65 180 H105 M255 180 H295 M180 75 V110 M180 250 V285"/>',
  heart: '<path d="M180 292 C135 250 44 193 44 120 C44 52 130 38 180 101 C230 38 316 52 316 120 C316 193 225 250 180 292 Z"/>',
  airplane: '<path d="M38 188 L146 166 L116 84 Q110 66 124 63 Q138 61 149 77 L205 153 L286 136 Q311 131 321 148 Q326 161 303 170 L220 204 L179 292 Q169 310 155 303 Q143 298 150 278 L165 202 L69 220 Q48 222 38 207 Z"/>',
  passport: '<rect x="72" y="42" width="216" height="276" rx="18"/><path d="M180 42 V318 M100 76 H154 M206 76 H260"/><circle cx="180" cy="176" r="55"/><path d="M125 176 H235 M180 121 C153 148 153 204 180 231 M180 121 C207 148 207 204 180 231"/>',
  suitcase: '<rect x="62" y="105" width="236" height="194" rx="22"/><path d="M132 105 V73 Q132 55 150 55 H210 Q228 55 228 73 V105 M62 164 H298 M180 164 V299 M93 132 V150 M267 132 V150"/>',
  rings: '<circle cx="142" cy="196" r="77"/><circle cx="218" cy="196" r="77"/><path d="M142 119 L160 92 L180 119 M218 119 L236 92 L256 119"/>',
  map_pin: '<path d="M180 318 C147 270 72 205 72 137 A108 108 0 1 1 288 137 C288 205 213 270 180 318 Z"/><circle cx="180" cy="137" r="37"/>',
  home: '<path d="M40 166 L180 48 L320 166 M70 147 V310 H290 V147 M145 310 V213 H215 V310 M102 185 H132 V215 H102 Z M232 185 H262 V215 H232 Z"/>',
  phone: '<rect x="106" y="35" width="148" height="290" rx="24"/><path d="M106 82 H254 M106 270 H254"/><circle cx="180" cy="296" r="7"/><path d="M136 110 H224 V228 H136 Z"/>',
  calendar: '<rect x="52" y="77" width="256" height="234" rx="18"/><path d="M52 135 H308 M112 48 V102 M248 48 V102 M104 177 H132 V205 H104 Z M166 177 H194 V205 H166 Z M228 177 H256 V205 H228 Z M104 235 H132 V263 H104 Z M166 235 H194 V263 H166 Z"/>',
  checklist: '<rect x="78" y="42" width="204" height="276" rx="16"/><path d="M125 104 L139 119 L163 89 M181 105 H240 M125 176 L139 191 L163 161 M181 177 H240 M125 248 L139 263 L163 233 M181 249 H240"/>',
  handshake: '<path d="M44 170 L100 112 L151 120 L180 143 L210 120 L260 112 L316 170 L270 226 L242 208 L216 236 L190 218 L165 245 L138 223 L115 239 Z M100 112 L133 82 L180 99 L210 120 M151 120 L205 165 Q218 178 205 191 Q193 203 178 191 L145 166 M242 208 L221 190 M216 236 L195 218 M165 245 L149 226"/>',
  envelope: '<rect x="42" y="93" width="276" height="176" rx="18"/><path d="M48 111 L180 211 L312 111 M48 253 L142 176 M312 253 L218 176"/>',
  coin: '<circle cx="180" cy="180" r="130"/><circle cx="180" cy="180" r="98"/><path d="M218 125 Q200 102 171 108 Q135 115 145 151 Q151 173 190 181 Q232 190 220 228 Q210 260 171 254 Q144 250 131 229 M180 86 V274"/>',
  family: '<circle cx="92" cy="113" r="38"/><circle cx="268" cy="113" r="38"/><circle cx="180" cy="162" r="32"/><path d="M30 297 V251 Q30 185 92 185 Q154 185 154 251 V297 M206 297 V251 Q206 185 268 185 Q330 185 330 251 V297 M126 297 V260 Q126 208 180 208 Q234 208 234 260 V297"/>',
  certificate: '<path d="M66 48 H294 V260 H66 Z M100 92 H260 M100 132 H240 M100 172 H220"/><circle cx="180" cy="232" r="30"/><path d="M160 257 L151 318 L180 298 L209 318 L200 257"/>',
  ticket: '<path d="M50 95 H310 V148 A32 32 0 0 0 310 212 V265 H50 V212 A32 32 0 0 0 50 148 Z M180 96 V125 M180 145 V170 M180 190 V215 M180 235 V264 M100 135 H145 M100 225 H145"/>',
  bridge: '<path d="M35 276 H325 M60 276 V169 M300 276 V169 M60 170 Q180 28 300 170 M60 205 Q180 99 300 205 M112 146 V276 M180 93 V276 M248 146 V276"/>',
  clock: '<circle cx="180" cy="180" r="133"/><path d="M180 83 V181 L246 216 M180 47 V62 M313 180 H298 M180 313 V298 M47 180 H62"/>',
  book: '<path d="M52 70 Q112 48 180 86 V300 Q112 262 52 284 Z M308 70 Q248 48 180 86 V300 Q248 262 308 284 Z M180 86 V300 M82 116 Q122 108 150 125 M82 151 Q122 143 150 160 M210 125 Q250 108 278 116 M210 160 Q250 143 278 151"/>',
  flower: '<path d="M180 172 C111 172 111 81 180 95 C249 81 249 172 180 172 C180 103 271 103 258 172 C271 241 180 241 180 172 C249 172 249 263 180 250 C111 263 111 172 180 172 C180 241 89 241 102 172 C89 103 180 103 180 172 Z M180 172 V318 M180 270 Q136 231 112 250 M180 290 Q224 251 248 270"/>',
  shield: '<path d="M180 42 L290 82 V165 Q290 257 180 318 Q70 257 70 165 V82 Z M124 177 L162 215 L239 132"/>',
  camera: '<path d="M48 112 H104 L131 77 H229 L256 112 H312 V286 H48 Z"/><circle cx="180" cy="198" r="60"/><circle cx="180" cy="198" r="31"/><path d="M273 146 H288"/>',
  train: '<path d="M95 60 H265 Q290 60 290 90 V236 Q290 266 265 266 H95 Q70 266 70 236 V90 Q70 60 95 60 Z M70 184 H290 M120 92 H165 V151 H120 Z M195 92 H240 V151 H195 Z M118 266 L88 310 M242 266 L272 310 M108 220 H136 M224 220 H252"/>',
  courthouse: '<path d="M40 130 L180 48 L320 130 Z M60 147 H300 M75 147 V274 M145 147 V274 M215 147 V274 M285 147 V274 M48 285 H312 M36 316 H324 M160 87 H200"/>',
  lightbulb: '<path d="M180 42 A104 104 0 0 0 119 230 Q137 249 140 274 H220 Q223 249 241 230 A104 104 0 0 0 180 42 Z M142 286 H218 M150 308 H210 M180 74 V111 M83 144 H113 M247 144 H277"/>',
  chart: '<path d="M50 48 V304 H315 M92 260 V190 H132 V260 M161 260 V135 H201 V260 M230 260 V82 H270 V260 M86 155 L167 106 L218 128 L283 58"/>',
};
export const palettes: Record<string, string[]> = {
  Illustration: ['#f5ead3','#473b30','#a95e41','#648579'],
  'Print & Surface': ['#eee0c9','#302c28','#b34d38','#867558'],
  'Shapes & Typography': ['#f1f0e9','#202b37','#2166a5','#db7942'],
  'Film & Motion': ['#172029','#f3e8d5','#e0ad63','#718d9c'],
  '3D Worlds': ['#252640','#f1e8ff','#b19ae8','#72bbbc'],
  'Data & Places': ['#edf0df','#283c31','#487e61','#b68242'],
  'Screens & Interfaces': ['#14212d','#e4f1fa','#4ca5cf','#a9c97d'],
  'Light & Signal': ['#151224','#f5e9ff','#db71e0','#53cddd'],
  Documentary: ['#e5ded0','#302c27','#b66e3e','#657c76'],
  'Characters & Panels': ['#f7edda','#41312e','#cb6946','#65799b'],
  'Handmade Materials': ['#eadbc0','#4d392e','#a2623b','#71876a'],
  'Science & Instruments': ['#142b36','#e4f2ec','#4fc5b5','#ddae65'],
  'Retro Play': ['#282340','#fce6bd','#f17676','#65c6bd'],
  'Product & Space': ['#e9e9e5','#292e35','#467d9c','#ab8a63'],
  'Abstract Motion': ['#191925','#f2edf6','#d75b9b','#65b8ce'],
};

export function lines(text: string, width: number, limit: number): string[] {
  const result: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const last = result.length - 1;
    if (last < 0 || result[last].length + word.length + 1 > width) result.push(word);
    else result[last] += ' ' + word;
  }
  return result.slice(0, limit);
}

