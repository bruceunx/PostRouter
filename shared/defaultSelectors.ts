// Shared declarative selector defaults & platform composer URL allowlist.
// Used by both Cloudflare Workers (worker/index.ts) and local preview (server.ts).
// Pure declarative CSS selectors only — zero executable JS strings.

export const ALLOWED_PLATFORMS = [
  'x',
  'linkedin',
  'facebook',
  'instagram',
  'tiktok',
  'reddit',
  'xiaohongshu',
  'douyin',
  'bilibili',
  'wechat_mp',
] as const;

export type SupportedPlatform = (typeof ALLOWED_PLATFORMS)[number];

export const PLATFORM_COMPOSER_URLS: Record<SupportedPlatform, string> = {
  x: 'https://x.com/home',
  linkedin: 'https://www.linkedin.com/feed/?shareActive=true',
  facebook: 'https://www.facebook.com/',
  instagram: 'https://www.instagram.com/',
  tiktok: 'https://www.tiktok.com/tiktokstudio/upload?from=webapp',
  reddit: 'https://www.reddit.com/submit',
  xiaohongshu: 'https://creator.xiaohongshu.com/publish/publish?source=official&target=image',
  douyin: 'https://creator.douyin.com/creator-micro/content/upload',
  bilibili: 'https://member.bilibili.com/platform/upload/video/frame',
  wechat_mp: 'https://mp.weixin.qq.com/',
};

export interface SelectorFieldDef {
  selectors: string[];
  mode: 'react_input' | 'paste_event' | 'file_transfer' | 'text_area' | 'rich_html';
}

export interface DefaultSelectorConfig {
  platform: SupportedPlatform;
  surface: 'composer';
  version: number;
  matchHosts: string[];
  openComposerButtonSelectors?: string[];
  mediaButtonSelectors?: string[];
  fields: Record<string, SelectorFieldDef>;
  checklistReminders: string[];
}

export const DEFAULT_SELECTOR_CONFIGS: Record<SupportedPlatform, DefaultSelectorConfig> = {
  linkedin: {
    platform: 'linkedin',
    surface: 'composer',
    version: 1,
    matchHosts: ['www.linkedin.com', 'linkedin.com'],
    openComposerButtonSelectors: [
      'button.share-box-feed-entry__trigger',
      'button[aria-label*="Start a post"]',
      'button[aria-label*="发动态"]',
      '.share-box-feed-entry__top-bar button',
    ],
    mediaButtonSelectors: [
      'button[aria-label*="Add media"]',
      'button[aria-label*="Add a photo"]',
      'button[aria-label*="Media"]',
      'button[aria-label*="添加媒体"]',
      'button[aria-label*="添加照片"]',
    ],
    fields: {
      body: {
        selectors: [
          'div.ql-editor[contenteditable="true"]',
          'div[role="textbox"][contenteditable="true"][aria-label*="Text editor"]',
          'div[role="textbox"][contenteditable="true"]',
          'div[contenteditable="true"]',
        ],
        mode: 'paste_event',
      },
      media: {
        selectors: [
          'input[type="file"][accept*="image"]',
          'input[type="file"][accept*="video"]',
          'input[type="file"]',
        ],
        mode: 'file_transfer',
      },
    },
    checklistReminders: [
      'Review image preview and alt text before clicking Post.',
      'Confirm external link preview if you included a URL.',
    ],
  },
  x: {
    platform: 'x',
    surface: 'composer',
    version: 5,
    matchHosts: ['x.com', 'twitter.com'],
    openComposerButtonSelectors: [
      'a[data-testid="SideNav_NewTweet_Button"]',
      'a[href="/compose/post"]',
    ],
    fields: {
      body: {
        selectors: [
          'div[role="dialog"] [data-testid="tweetTextarea_0"] [contenteditable="true"]',
          'div[role="dialog"] [data-testid="tweetTextarea_0"][contenteditable="true"]',
          'div[role="dialog"] div.public-DraftEditor-content[contenteditable="true"]',
          'div[role="dialog"] [role="textbox"][contenteditable]',
          'div[role="dialog"] [contenteditable="true"]',
          'div[role="dialog"] [contenteditable="plaintext-only"]',
          '[data-testid="tweetTextarea_0"] [contenteditable="true"]',
          '[data-testid="tweetTextarea_0"][contenteditable="true"]',
          'div.public-DraftEditor-content[contenteditable="true"]',
          'div[role="textbox"][contenteditable]',
          'div[contenteditable="true"][aria-label*="Post text"]',
          'div[contenteditable="true"][aria-label*="Tweet text"]',
          'div[contenteditable="true"][aria-label*="发布帖子"]',
          'div[contenteditable="true"][aria-label*="有什么新鲜事"]',
          '[contenteditable="true"]',
        ],
        mode: 'paste_event',
      },
      media: {
        selectors: [
          'div[role="dialog"] input[data-testid="fileInput"]',
          'div[role="dialog"] input[type="file"][accept*="image"]',
          'div[role="dialog"] input[type="file"]',
          'div[data-testid="primaryColumn"] input[data-testid="fileInput"]',
          'input[data-testid="fileInput"]',
          'div[data-testid="primaryColumn"] input[type="file"][accept*="image"]',
          'input[type="file"][accept*="image"]',
          'input[type="file"]',
        ],
        mode: 'file_transfer',
      },
    },
    checklistReminders: ['Verify character count and image crop before clicking Post.'],
  },
  facebook: {
    platform: 'facebook',
    surface: 'composer',
    version: 2,
    matchHosts: ['www.facebook.com', 'facebook.com'],
    openComposerButtonSelectors: [
      'div[role="button"][aria-label*="Create a post"]',
      'div[role="button"][aria-label*="Create post"]',
      'div[role="button"][aria-label*="What\'s on your mind"]',
      'div[aria-label*="创建帖子"]',
      'div[aria-label*="分享你的新鲜事"]',
    ],
    mediaButtonSelectors: [
      'div[role="dialog"] div[role="button"][aria-label*="Photo/video"]',
      'div[role="dialog"] div[aria-label*="Photo/video"]',
      'div[role="dialog"] div[role="button"][aria-label*="照片/视频"]',
      'div[role="dialog"] div[aria-label*="照片/视频"]',
    ],
    fields: {
      body: {
        selectors: [
          'div[role="dialog"] div[data-lexical-editor="true"][contenteditable="true"]',
          'div[role="dialog"] div[data-lexical-editor="true"]',
          'div[role="dialog"] div[contenteditable="true"][role="textbox"]',
          'div[role="dialog"] [aria-label*="What\'s on your mind"][contenteditable="true"]',
          'div[role="dialog"] [aria-label*="分享你的新鲜事"][contenteditable="true"]',
          'div[role="dialog"] [aria-label*="写点什么"][contenteditable="true"]',
          'div[role="dialog"] [aria-label*="你在想什么"][contenteditable="true"]',
          'div[role="dialog"] [contenteditable="true"]',
        ],
        mode: 'paste_event',
      },
      media: {
        selectors: [
          'div[role="dialog"] input[type="file"][accept*="image"]',
          'div[role="dialog"] input[type="file"][accept*="video"]',
          'div[role="dialog"] input[type="file"]',
          'input[type="file"][accept*="image"]',
        ],
        mode: 'file_transfer',
      },
    },
    checklistReminders: ['Check audience selector and AI label before posting.'],
  },
  instagram: {
    platform: 'instagram',
    surface: 'composer',
    version: 2,
    matchHosts: ['www.instagram.com', 'instagram.com'],
    openComposerButtonSelectors: [
      'svg[aria-label="New post"]',
      'svg[aria-label="New Post"]',
      'svg[aria-label="Create"]',
      'a[href="#"] svg[aria-label*="New post"]',
      'svg[aria-label*="创建"]',
      'svg[aria-label*="新建帖子"]',
    ],
    fields: {
      body: {
        selectors: [
          'div[role="dialog"] div[aria-label="Write a caption..."][contenteditable="true"]',
          'div[role="dialog"] div[aria-label*="Write a caption"][contenteditable="true"]',
          'div[role="dialog"] div[aria-label*="添加说明"][contenteditable="true"]',
          'div[role="dialog"] div[aria-label*="说明"][contenteditable="true"]',
          'div[role="dialog"] div[data-lexical-editor="true"][contenteditable="true"]',
          'div[role="dialog"] div[role="textbox"][contenteditable="true"]',
          'div[role="dialog"] div[contenteditable="true"]',
          'div[role="dialog"] textarea[aria-label*="caption"]',
        ],
        mode: 'paste_event',
      },
      media: {
        selectors: [
          'div[role="dialog"] input[type="file"][accept*="image"]',
          'div[role="dialog"] input[type="file"]',
          'input[type="file"][accept*="image"]',
          'input[type="file"]',
        ],
        mode: 'file_transfer',
      },
    },
    checklistReminders: ['Links in Instagram captions are not clickable — reference link in bio.'],
  },
  tiktok: {
    platform: 'tiktok',
    surface: 'composer',
    version: 2,
    matchHosts: ['www.tiktok.com', 'tiktok.com'],
    fields: {
      body: {
        selectors: [
          'div.public-DraftEditor-content[contenteditable="true"]',
          'div[data-contents="true"][contenteditable="true"]',
          'div.notranslate[contenteditable="true"]',
          'div[contenteditable="true"][role="combobox"]',
          'div[contenteditable="true"][aria-label*="Caption"]',
          'div[contenteditable="true"][aria-label*="caption"]',
          'div[contenteditable="true"]',
        ],
        mode: 'paste_event',
      },
      media: {
        selectors: [
          'input[type="file"][accept*="video"]',
          'input[type="file"][accept*="mp4"]',
          'input[type="file"][accept*="image"]',
          'input[type="file"]',
        ],
        mode: 'file_transfer',
      },
    },
    checklistReminders: [
      'Review video preview, cover thumbnail, and Who can watch setting before clicking Post.',
      'Enable TikTok "AI-generated content" disclosure switch if AI created or edited the clip.',
    ],
  },
  reddit: {
    platform: 'reddit',
    surface: 'composer',
    version: 2,
    matchHosts: ['www.reddit.com', 'old.reddit.com', 'reddit.com'],
    fields: {
      title: {
        selectors: [
          'faceplate-textarea-input[name="title"]',
          'textarea[name="title"]',
          'input[name="title"]',
          'textarea#innerTextArea',
          'textarea[placeholder*="Title"]',
          'input[placeholder*="Title"]',
          'textarea[aria-label*="Title"]',
        ],
        mode: 'react_input',
      },
      body: {
        selectors: [
          'shreddit-composer div[role="textbox"][contenteditable="true"]',
          'div[role="textbox"][contenteditable="true"]',
          'div[name="body"] [contenteditable="true"]',
          'textarea[name="text"]',
        ],
        mode: 'text_area',
      },
      media: {
        selectors: ['input[type="file"][accept*="image"]', 'input[type="file"]'],
        mode: 'file_transfer',
      },
    },
    checklistReminders: ['Pick the target subreddit and check its flair & AI rules.'],
  },
  xiaohongshu: {
    platform: 'xiaohongshu',
    surface: 'composer',
    version: 2,
    matchHosts: ['creator.xiaohongshu.com', 'creator.rednote.com'],
    fields: {
      title: {
        selectors: [
          'div.d-input input',
          'input.d-text[placeholder*="标题"]',
          'input[placeholder*="填写标题"]',
          'input[placeholder*="标题"]',
          'input[maxlength="20"]',
        ],
        mode: 'react_input',
      },
      body: {
        selectors: [
          'div.tiptap.ProseMirror[contenteditable="true"]',
          'div.ProseMirror[contenteditable="true"]',
          'div#post-textarea[contenteditable="true"]',
          'div[role="textbox"][contenteditable="true"]',
          'div[contenteditable="true"]',
        ],
        mode: 'paste_event',
      },
      media: {
        selectors: [
          'input.upload-input[type="file"]',
          'input[type="file"][accept*="image"]',
          'input[type="file"][accept*="video"]',
          'input[type="file"]',
        ],
        mode: 'file_transfer',
      },
    },
    checklistReminders: [
      'Confirm vertical 3:4 cover crop and topic tags.',
      'Tick the AI-synthesized content box if AI assisted.',
    ],
  },
  douyin: {
    platform: 'douyin',
    surface: 'composer',
    version: 2,
    matchHosts: ['creator.douyin.com'],
    fields: {
      title: {
        selectors: [
          'input[placeholder*="填写作品标题"]',
          'input[placeholder*="好的标题"]',
          'input[placeholder*="标题"]',
          'textarea[placeholder*="标题"]',
          'input.semi-input[maxlength="30"]',
          'input[maxlength="30"]',
        ],
        mode: 'react_input',
      },
      body: {
        selectors: [
          'div.zone-container[contenteditable="true"]',
          'div[data-slate-editor="true"][contenteditable="true"]',
          'div.editor-kit-container [contenteditable="true"]',
          'div[aria-placeholder*="作品简介"][contenteditable="true"]',
          'div[data-placeholder*="作品简介"][contenteditable="true"]',
          'div[aria-placeholder*="添加作品描述"][contenteditable="true"]',
          'div[data-placeholder*="添加作品描述"][contenteditable="true"]',
          'div[role="textbox"][contenteditable="true"]',
          'textarea[placeholder*="作品简介"]',
          'textarea[placeholder*="添加描述"]',
          'div[contenteditable="true"]',
        ],
        mode: 'paste_event',
      },
      media: {
        selectors: [
          'input[type="file"][accept*="video"]',
          'input[type="file"][accept*="image"]',
          'input.upload-btn[type="file"]',
          'input[type="file"]',
        ],
        mode: 'file_transfer',
      },
    },
    checklistReminders: ['Confirm cover frame and AI-generated declaration before submitting.'],
  },
  bilibili: {
    platform: 'bilibili',
    surface: 'composer',
    version: 2,
    matchHosts: ['member.bilibili.com'],
    mediaButtonSelectors: [
      'button.ql-image',
      '[title*="图片"]',
      '[aria-label*="图片"]',
      '[data-tooltip*="图片"]',
    ],
    fields: {
      title: {
        selectors: [
          'textarea[placeholder*="请输入标题"]',
          'input[placeholder*="请输入标题"]',
          'textarea[placeholder*="标题"]',
          'input[placeholder*="标题"]',
          'input.input-val',
          '.title-container textarea',
          '.title-container input',
        ],
        mode: 'react_input',
      },
      body: {
        selectors: [
          'div.ql-editor[contenteditable="true"]',
          'div.ProseMirror[contenteditable="true"]',
          'div[role="textbox"][contenteditable="true"]',
          'textarea[placeholder*="简介"]',
          'body[contenteditable="true"]',
          'div[contenteditable="true"]',
        ],
        mode: 'paste_event',
      },
      media: {
        selectors: [
          'input[type="file"][accept*="video"]',
          'input[type="file"][accept*="image"]',
          'input[type="file"]',
        ],
        mode: 'file_transfer',
      },
    },
    checklistReminders: ['Verify partition/category and AI disclosure note before submitting.'],
  },
  wechat_mp: {
    platform: 'wechat_mp',
    surface: 'composer',
    version: 2,
    matchHosts: ['mp.weixin.qq.com'],
    fields: {
      title: {
        selectors: [
          '.title-editor__input .ProseMirror',
          '.title-editor__input [contenteditable="true"]',
          '.title-editor__input textarea',
          '[class*="title-editor" i] .ProseMirror',
          '[class*="title-editor" i] [contenteditable="true"]',
          '#js_title_main .ProseMirror',
          '.js_title_main .ProseMirror',
          'textarea#title',
          'input#title',
          'div#title[contenteditable="true"]',
          '#js_title_main [contenteditable="true"]',
          '.js_title_main [contenteditable="true"]',
          '.js_title_main textarea',
          '.js_title_main input',
          '.title_editor [contenteditable="true"]',
          '.appmsg_title [contenteditable="true"]',
          'textarea[name="title"]',
          'input[name="title"]',
          'textarea[placeholder*="请在这里输入标题"]',
          'input[placeholder*="请在这里输入标题"]',
          '[data-placeholder*="请在这里输入标题"][contenteditable="true"]',
          'textarea[placeholder*="请输入标题"]',
          'input[placeholder*="请输入标题"]',
          'textarea[placeholder*="标题"]',
          'input[placeholder*="标题"]',
          '[data-placeholder*="标题"][contenteditable="true"]',
        ],
        mode: 'react_input',
      },
      body: {
        selectors: [
          'div.ProseMirror[contenteditable="true"]',
          'div.edui-body-container[contenteditable="true"]',
          'div.rich_media_content[contenteditable="true"]',
          'div[role="textbox"][contenteditable="true"]',
        ],
        mode: 'rich_html',
      },
      media: {
        selectors: ['input[type="file"][accept*="image"]', 'input[type="file"]'],
        mode: 'file_transfer',
      },
    },
    checklistReminders: [
      'Confirm article title (max 64 chars) and upload/crop the cover image.',
      'Preview mobile formatting and enable WeChat AI disclosure statement.',
    ],
  },
};

export function isSupportedPlatform(value: unknown): value is SupportedPlatform {
  return typeof value === 'string' && (ALLOWED_PLATFORMS as readonly string[]).includes(value);
}

export function buildRedditComposerUrl(subreddit?: string, useOldReddit = false): string {
  const host = useOldReddit ? 'https://old.reddit.com' : 'https://www.reddit.com';
  const raw = typeof subreddit === 'string' ? subreddit.trim() : '';
  const cleaned = raw.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!cleaned) return `${host}/submit`;

  const userMatch = /^(?:u|user)\/([a-zA-Z0-9_-]{2,50})$/i.exec(cleaned) || /^u_([a-zA-Z0-9_-]{2,50})$/i.exec(cleaned);
  if (userMatch) {
    return `${host}/user/${encodeURIComponent(userMatch[1])}/submit`;
  }

  const subMatch = /^(?:r\/)?([a-zA-Z0-9_]{2,50})$/i.exec(cleaned);
  if (subMatch) {
    return `${host}/r/${encodeURIComponent(subMatch[1])}/submit`;
  }

  return `${host}/submit`;
}
