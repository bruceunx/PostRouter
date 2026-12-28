const MAX_SVG_INPUT_LENGTH = 100_000;
const MAX_INLINE_SVGS = 9;

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'defs',
  'title',
  'desc',
  'symbol',
  'use',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'lineargradient',
  'radialgradient',
  'stop',
  'clippath',
  'mask',
  'pattern',
  'marker',
  'filter',
  'fegaussianblur',
  'feoffset',
  'fecolormatrix',
  'feblend',
  'femerge',
  'femergenode',
  'fedropshadow',
]);

const ALLOWED_SVG_ATTRS = new Set([
  'id',
  'class',
  'role',
  'aria-label',
  'aria-hidden',
  'viewbox',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'dx',
  'dy',
  'd',
  'points',
  'transform',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'color',
  'preserveaspectratio',
  'clip-path',
  'clip-rule',
  'mask',
  'filter',
  'marker-start',
  'marker-mid',
  'marker-end',
  'markerwidth',
  'markerheight',
  'refx',
  'refy',
  'orient',
  'gradientunits',
  'gradienttransform',
  'spreadmethod',
  'patternunits',
  'patterncontentunits',
  'patterntransform',
  'offset',
  'stop-color',
  'stop-opacity',
  'fx',
  'fy',
  'fr',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'letter-spacing',
  'word-spacing',
  'textlength',
  'lengthadjust',
  'xml:space',
  'stddeviation',
  'in',
  'in2',
  'result',
  'mode',
  'values',
  'type',
  'flood-color',
  'flood-opacity',
  'href',
  'xlink:href',
]);

const URL_REFERENCE_ATTRS = new Set([
  'fill',
  'stroke',
  'clip-path',
  'mask',
  'filter',
  'marker-start',
  'marker-mid',
  'marker-end',
]);

const SAFE_INTERNAL_FRAGMENT_RE = /^#[A-Za-z0-9_.:-]+$/;
const SAFE_CSS_URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;

export interface ExtractedSvgAsset {
  dataUrl: string;
  rawSanitized: string;
  label: string;
}

export function isSvgImageUrl(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (/^data:image\/svg\+xml(?:[;,]|$)/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return /\.svg$/i.test(parsed.pathname);
  } catch {
    return /\.svg(?:[?#]|$)/i.test(trimmed);
  }
}

function sanitizeUrlReferences(value: string): string | null {
  let unsafe = false;
  const cleaned = value.replace(SAFE_CSS_URL_RE, (full, _quote: string, target: string) => {
    const trimmedTarget = target.trim();
    if (!SAFE_INTERNAL_FRAGMENT_RE.test(trimmedTarget)) {
      unsafe = true;
      return '';
    }
    return full;
  });
  return unsafe ? null : cleaned;
}

function cloneSanitizedElement(
  source: Element,
  targetDoc: XMLDocument
): Element | null {
  const localTag = source.localName || source.tagName;
  const tagLower = localTag.toLowerCase();
  if (!ALLOWED_SVG_TAGS.has(tagLower)) {
    return null;
  }

  const outEl = targetDoc.createElementNS(SVG_NS, localTag);

  for (const attr of Array.from(source.attributes)) {
    const attrNameLower = attr.name.toLowerCase();
    if (attrNameLower.startsWith('on')) continue;
    if (attrNameLower === 'xmlns' || attrNameLower === 'xmlns:xlink') continue;
    if (!ALLOWED_SVG_ATTRS.has(attrNameLower)) continue;

    const rawValue = attr.value.trim();

    if (attrNameLower === 'href' || attrNameLower === 'xlink:href') {
      if (!SAFE_INTERNAL_FRAGMENT_RE.test(rawValue)) continue;
      if (attrNameLower === 'xlink:href') {
        outEl.setAttributeNS(XLINK_NS, 'xlink:href', rawValue);
      } else {
        outEl.setAttribute('href', rawValue);
      }
      continue;
    }

    if (URL_REFERENCE_ATTRS.has(attrNameLower) && /url\s*\(/i.test(rawValue)) {
      const safeVal = sanitizeUrlReferences(rawValue);
      if (safeVal === null) continue;
      outEl.setAttribute(attr.name, safeVal);
      continue;
    }

    if (/javascript\s*:|vbscript\s*:|data\s*:/i.test(rawValue)) {
      continue;
    }

    outEl.setAttribute(attr.name, attr.value);
  }

  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      if (child.textContent) {
        outEl.appendChild(targetDoc.createTextNode(child.textContent));
      }
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const cleanChild = cloneSanitizedElement(child as Element, targetDoc);
      if (cleanChild) {
        outEl.appendChild(cleanChild);
      }
    }
  }

  return outEl;
}

export function sanitizeSvgMarkup(rawSvg: string): string | null {
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') {
    return null;
  }
  const trimmed = rawSvg.trim();
  if (!trimmed || trimmed.length > MAX_SVG_INPUT_LENGTH) return null;
  if (!/<svg[\s>]/i.test(trimmed)) return null;

  let parsed: Document;
  try {
    parsed = new DOMParser().parseFromString(trimmed, 'image/svg+xml');
  } catch {
    return null;
  }

  if (parsed.getElementsByTagName('parsererror').length > 0) {
    return null;
  }

  const root = parsed.documentElement;
  if (!root || (root.localName || root.tagName).toLowerCase() !== 'svg') {
    return null;
  }

  const outDoc = document.implementation.createDocument(SVG_NS, 'svg', null);
  const cleanRoot = cloneSanitizedElement(root, outDoc);
  if (!cleanRoot) return null;

  cleanRoot.setAttribute('xmlns', SVG_NS);
  outDoc.replaceChild(cleanRoot, outDoc.documentElement);

  const hasRenderableChild = cleanRoot.childElementCount > 0 || Boolean(cleanRoot.textContent?.trim());
  if (!hasRenderableChild) return null;

  try {
    return new XMLSerializer().serializeToString(cleanRoot);
  } catch {
    return null;
  }
}

export function svgMarkupToDataUrl(rawSvg: string): {
  dataUrl: string;
  rawSanitized: string;
} | null {
  const sanitized = sanitizeSvgMarkup(rawSvg);
  if (!sanitized) return null;
  return {
    rawSanitized: sanitized,
    dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sanitized)}`,
  };
}

const FENCED_SVG_RE = /```(?:svg|xml)\s*\n([\s\S]*?<svg\b[\s\S]*?<\/svg>)\s*```/gi;
const RAW_SVG_RE = /<svg\b[^>]*>[\s\S]*?<\/svg>/gi;

/**
 * Extracts inline `<svg>...</svg>` snippets (fenced or standalone) from Material text,
 * sanitizes them strictly, and strips them from the returned text so thumbnails and
 * body text stay cleanly separated.
 */
export function extractSvgFromText(text: string): {
  cleanedText: string;
  svgs: ExtractedSvgAsset[];
} {
  if (!text || !/<svg\b/i.test(text)) {
    return { cleanedText: text, svgs: [] };
  }

  const svgs: ExtractedSvgAsset[] = [];
  const seen = new Set<string>();

  const captureSvg = (rawBlock: string, fullMatch: string): string => {
    const converted = svgMarkupToDataUrl(rawBlock);
    if (!converted) return fullMatch;
    if (!seen.has(converted.dataUrl) && svgs.length < MAX_INLINE_SVGS) {
      seen.add(converted.dataUrl);
      svgs.push({
        dataUrl: converted.dataUrl,
        rawSanitized: converted.rawSanitized,
        label: `SVG ${svgs.length + 1}`,
      });
    }
    return '';
  };

  let cleaned = text.replace(FENCED_SVG_RE, (full, inner: string) => captureSvg(inner, full));
  cleaned = cleaned.replace(RAW_SVG_RE, (full) => captureSvg(full, full));
  cleaned = cleaned.replace(/\n{3,}/g, '\n\n').trim();

  return { cleanedText: cleaned, svgs };
}
