#version 300 es
precision highp float;

uniform sampler2D u_outgoing;
uniform sampler2D u_incoming;
uniform float u_progress;
uniform float u_lineWidth;
uniform vec3 u_lineColor;
in vec2 v_texCoord;
out vec4 pixel;

// An editorial wipe with a constant-velocity middle and eased handles.
void main() {
  float t = clamp(u_progress, 0.0, 1.0);
  float travel = t*t*t * (10.0 + t*(6.0*t - 15.0));
  float width = max(0.0, u_lineWidth) * 0.8;
  float feather = max(0.5 * fwidth(v_texCoord.x), 0.00001);
  float margin = width + feather;
  float distanceToCut = v_texCoord.x - mix(-margin, 1.0+margin, travel);
  float wipe = smoothstep(-feather, feather, distanceToCut);
  vec4 before = texture(u_outgoing, v_texCoord);
  vec4 after = texture(u_incoming, v_texCoord);
  float bar = 1.0 - smoothstep(width-feather, width+feather, abs(distanceToCut));
  pixel = mix(mix(after, before, wipe), vec4(u_lineColor, 1.0), bar * min(2.0*width/feather, 1.0));
}
