export interface VideoRate {
  family: string;
  resolution: string;
  unit: string;
  price_usd: number;
}
export interface VideoPricing {
  version?: string;
  models?: Array<{ modality: string; rates: VideoRate[] }>;
}

/** Mirror the published WanGP video rate selection. Prices are per output second. */
export function publishedVideoRate(pricing: VideoPricing | undefined, modelType: string, modelName: string, resolution: string): number | null {
  const dimensions = resolution.match(/^(\d+)x(\d+)$/i);
  if (!dimensions) return null;
  const width = Number(dimensions[1]), height = Number(dimensions[2]);
  const side = Math.min(width, height);
  const rates = pricing?.models?.find((model) => model.modality === 'video')?.rates ?? [];
  const get = (family: string, tier: string) => rates.find((rate) =>
    rate.family === family && rate.resolution === tier && rate.unit === 'output_second'
      && Number.isFinite(rate.price_usd) && rate.price_usd > 0)?.price_usd;
  const type = modelType.toLowerCase();
  const isH3 = /(?:^|[_-])minimax[_-]?h3(?:[_-]|$)/.test(type);
  const is25 = /(?:^|[_-])ltx[_-]?2[_-]?25(?:[_-]|$)/.test(type);
  const is23 = /(?:^|[_-])ltx[_-]?2[_-]?23(?:[_-]|$)/.test(type) || /^ltx2_22b(?:_|$)/.test(type);
  if (isH3 || is25 || is23) {
    const family = isH3 ? 'minimax_h3' : is25 ? 'ltx2_5' : 'ltx2_3';
    const tiers = isH3 ? [480, 540, 768, 1080] : [720, 1080, 1440, 2160];
    const limit = tiers.find((value) => side <= value);
    const price = limit && get(family, String(limit) + 'p');
    if (price) return price;
  }
  const tier = height <= 720 ? 'up_to_720p' : '1080p';
  const familyText = (modelType + ' ' + modelName).toLowerCase();
  const wan = /wan/.test(familyText) || /^(flf2v|fun_inp|i2v|animate|infinitetalk|bernin[i]|multitalk|vace|t2v|ti2v)(?:_|$)/.test(type);
  const otherFamily = /minimax|hunyuan|fibo|kandinsky|magi/.test(familyText);
  const family = wan ? 'wan' : otherFamily ? 'minimax|hunyuan|fibo|kandinsky|magi' : 'other';
  let price = get(family, tier);
  if (type === 'ltx2_25_22b_distilled') price = height <= 720 ? 0.01 : 0.012;
  if (price == null) return null;
  if (height > 1080) price *= (width * height) / (1920 * 1080);
  return Math.round(price * 10000) / 10000;
}
