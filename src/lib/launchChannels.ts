import type {
  LaunchChannelCategory,
  LaunchChannelStatus,
  ProjectItem,
  ProjectLaunchChannel,
} from './schemas';

export interface LaunchPlatformTemplate {
  key: string;
  name: string;
  url: string;
  category: LaunchChannelCategory;
  region: 'global' | 'china';
  noteEn: string;
  noteZh: string;
  isDefault?: boolean;
}

export const DEFAULT_LAUNCH_TEMPLATES: LaunchPlatformTemplate[] = [
  {
    key: 'producthunt',
    name: 'Product Hunt',
    url: 'https://www.producthunt.com/posts/new',
    category: 'directory',
    region: 'global',
    noteEn: 'Daily maker launchpad for SaaS, apps, and indie tools',
    noteZh: '全球最知名的产品首发平台，适合获取早期用户与外链',
    isDefault: true,
  },
  {
    key: 'betterlaunch',
    name: 'BetterLaunch',
    url: 'https://betterlaunch.co/',
    category: 'directory',
    region: 'global',
    noteEn: 'Indie startup launch queue and SEO directory exposure',
    noteZh: '面向独立开发者与初创产品的发布榜单与目录收录',
    isDefault: true,
  },
  {
    key: 'xianyu',
    name: '闲鱼 (Xianyu)',
    url: 'https://www.goofish.com/',
    category: 'marketplace',
    region: 'china',
    noteEn: 'Direct Chinese marketplace for licenses, tools, and early sales',
    noteZh: '适合直接上架软件激活码、定制服务与快速验证付费需求',
    isDefault: true,
  },
  {
    key: 'taobao',
    name: '淘宝 (Taobao)',
    url: 'https://www.taobao.com/',
    category: 'marketplace',
    region: 'china',
    noteEn: 'Large Chinese storefront for digital products and subscriptions',
    noteZh: '适合上架软件授权、订阅卡密与长期店铺运营',
    isDefault: true,
  },
  {
    key: 'reddit-sideproject',
    name: 'Reddit r/SideProject',
    url: 'https://www.reddit.com/r/SideProject/',
    category: 'community',
    region: 'global',
    noteEn: 'Friendly maker community for honest feedback and launch stories',
    noteZh: '独立开发者分享社区，适合发开发故事并收集真实反馈',
    isDefault: true,
  },
  {
    key: 'gumroad',
    name: 'Gumroad',
    url: 'https://app.gumroad.com/products/new',
    category: 'marketplace',
    region: 'global',
    noteEn: 'Sell one-time licenses, digital downloads, and software directly',
    noteZh: '适合直接售卖软件买断授权、数字安装包与电子产品',
    isDefault: true,
  },
  {
    key: 'etsy',
    name: 'Etsy',
    url: 'https://www.etsy.com/your/shops/me/listing-editor/create',
    category: 'marketplace',
    region: 'global',
    noteEn: 'Global digital marketplace for templates, tools, and one-time downloads',
    noteZh: '海外数字商品与模板交易市场，适合售卖一次性下载与工具模板',
    isDefault: true,
  },
  {
    key: 'alternativeto',
    name: 'AlternativeTo',
    url: 'https://alternativeto.net/suggest/',
    category: 'directory',
    region: 'global',
    noteEn: 'Get discovered as an alternative to established competitors',
    noteZh: '作为主流产品的替代品出现在高意图搜索结果中',
    isDefault: true,
  },
  {
    key: 'macupdate',
    name: 'MacUpdate',
    url: 'https://www.macupdate.com/',
    category: 'directory',
    region: 'global',
    noteEn: 'macOS software discovery directory for app listings, reviews, and updates',
    noteZh: 'macOS 软件发现与更新目录，适合上架 Mac 应用与积累评分',
    isDefault: true,
  },
];

export const SUGGESTED_LAUNCH_TEMPLATES: LaunchPlatformTemplate[] = [
  // Global Communities & Directories
  {
    key: 'hacker-news',
    name: 'Hacker News (Show HN)',
    url: 'https://news.ycombinator.com/submit',
    category: 'community',
    region: 'global',
    noteEn: 'High-signal technical audience for Show HN launches',
    noteZh: '高质量技术开发者社区，Show HN 容易带来爆发流量',
  },
  {
    key: 'indie-hackers',
    name: 'Indie Hackers',
    url: 'https://www.indiehackers.com/products',
    category: 'community',
    region: 'global',
    noteEn: 'Share revenue milestones, build logs, and launch posts',
    noteZh: '分享开发历程、定价与增长复盘的独立创作者社区',
  },
  {
    key: 'reddit-saas',
    name: 'Reddit r/SaaS',
    url: 'https://www.reddit.com/r/SaaS/',
    category: 'community',
    region: 'global',
    noteEn: 'B2B founders discussing pricing, distribution, and tools',
    noteZh: '聚焦 SaaS 增长、定价与产品冷启动的讨论版块',
  },
  {
    key: 'reddit-entrepreneur',
    name: 'Reddit r/entrepreneur',
    url: 'https://www.reddit.com/r/entrepreneur/',
    category: 'community',
    region: 'global',
    noteEn: 'Broad founder community for case studies and problem validation',
    noteZh: '适合发布实战案例、验证需求与寻找早期用户',
  },
  {
    key: 'g2',
    name: 'G2',
    url: 'https://sell.g2.com/claim-your-product',
    category: 'review',
    region: 'global',
    noteEn: 'B2B software reviews and category comparison listings',
    noteZh: '权威软件评价与对比平台，提升信任度与搜索曝光',
  },
  {
    key: 'capterra',
    name: 'Capterra',
    url: 'https://www.capterra.com/vendors/sign-up',
    category: 'review',
    region: 'global',
    noteEn: 'Software buyer directory with strong search intent',
    noteZh: '高搜索意图的软件选型目录与评测平台',
  },
  {
    key: 'alternativeto',
    name: 'AlternativeTo',
    url: 'https://alternativeto.net/suggest/',
    category: 'directory',
    region: 'global',
    noteEn: 'Get discovered as an alternative to established competitors',
    noteZh: '作为主流产品的替代品出现在高意图搜索结果中',
  },
  {
    key: 'macupdate',
    name: 'MacUpdate',
    url: 'https://www.macupdate.com/',
    category: 'directory',
    region: 'global',
    noteEn: 'macOS software discovery directory for app listings, reviews, and updates',
    noteZh: 'macOS 软件发现与更新目录，适合上架 Mac 应用与积累评分',
  },
  {
    key: 'betalist',
    name: 'BetaList',
    url: 'https://betalist.com/submit',
    category: 'directory',
    region: 'global',
    noteEn: 'Early-stage startup discovery for waitlist and beta users',
    noteZh: '专注于早期项目与内测候补名单的新品发现站',
  },
  {
    key: 'peerlist',
    name: 'Peerlist Launchpad',
    url: 'https://peerlist.io/launchpad',
    category: 'directory',
    region: 'global',
    noteEn: 'Weekly launchpad curated by builders and product designers',
    noteZh: '面向开发者与设计师的每周新品发布榜',
  },
  {
    key: 'uneed',
    name: 'Uneed',
    url: 'https://www.uneed.best/submit-a-tool',
    category: 'directory',
    region: 'global',
    noteEn: 'Curated daily launch list for indie SaaS and utilities',
    noteZh: '每日精选工具榜单，适合独立 SaaS 与效率应用',
  },
  {
    key: 'microlaunch',
    name: 'Microlaunch',
    url: 'https://microlaunch.net/',
    category: 'directory',
    region: 'global',
    noteEn: 'Multi-week launch exposure focused on maker feedback',
    noteZh: '周期更长的微型产品发布平台，注重反馈互动',
  },
  {
    key: 'devhunt',
    name: 'DevHunt',
    url: 'https://devhunt.org/',
    category: 'directory',
    region: 'global',
    noteEn: 'Launchpad specifically built for developer tools and APIs',
    noteZh: '专为开发者工具、CLI 与 API 打造的发布平台',
  },
  {
    key: 'saashub',
    name: 'SaaSHub',
    url: 'https://www.saashub.com/submit',
    category: 'directory',
    region: 'global',
    noteEn: 'Independent software marketplace and competitor comparisons',
    noteZh: '独立的软件目录与竞品对比站，利于长尾 SEO',
  },
  {
    key: 'taaft',
    name: "There's An AI For That",
    url: 'https://theresanaiforthat.com/submit/',
    category: 'directory',
    region: 'global',
    noteEn: 'Large directory if your app includes AI workflows',
    noteZh: '如果应用含 AI 能力，可获得持续搜索与分类曝光',
  },
  {
    key: 'trustpilot',
    name: 'Trustpilot',
    url: 'https://business.trustpilot.com/',
    category: 'review',
    region: 'global',
    noteEn: 'Public customer reviews for brand trust and SEO',
    noteZh: '公开用户口碑评价，增强网站转化与品牌信任',
  },
  {
    key: 'chrome-store',
    name: 'Chrome Web Store',
    url: 'https://chrome.google.com/webstore/devconsole',
    category: 'marketplace',
    region: 'global',
    noteEn: 'Official distribution for Chrome browser extensions',
    noteZh: 'Chrome 浏览器插件官方商店分发入口',
  },
  {
    key: 'app-store',
    name: 'Apple App Store',
    url: 'https://appstoreconnect.apple.com/',
    category: 'marketplace',
    region: 'global',
    noteEn: 'Official macOS and iOS App Store Connect distribution',
    noteZh: 'macOS / iOS 应用官方商店上架与版本发布',
  },
  {
    key: 'gumroad',
    name: 'Gumroad',
    url: 'https://app.gumroad.com/products/new',
    category: 'marketplace',
    region: 'global',
    noteEn: 'Sell one-time licenses, digital downloads, and software directly',
    noteZh: '适合直接售卖软件买断授权、数字安装包与电子产品',
  },
  {
    key: 'etsy',
    name: 'Etsy',
    url: 'https://www.etsy.com/your/shops/me/listing-editor/create',
    category: 'marketplace',
    region: 'global',
    noteEn: 'Global digital marketplace for templates, tools, and one-time downloads',
    noteZh: '海外数字商品与模板交易市场，适合售卖一次性下载与工具模板',
  },

  // China Launch Channels
  {
    key: 'v2ex',
    name: 'V2EX 分享创造',
    url: 'https://www.v2ex.com/go/create',
    category: 'china',
    region: 'china',
    noteEn: 'Active Chinese developer forum for side projects and feedback',
    noteZh: '国内活跃度很高的开发者板块，适合首发与收集反馈',
  },
  {
    key: 'xiaohongshu',
    name: '小红书 (Xiaohongshu)',
    url: 'https://creator.xiaohongshu.com/',
    category: 'china',
    region: 'china',
    noteEn: 'Visual demos, use-case posts, and organic consumer discovery',
    noteZh: '适合发图文演示、使用场景种草与引流私域',
  },
  {
    key: 'eleduck',
    name: '电鸭社区 (Eleduck)',
    url: 'https://eleduck.com/',
    category: 'china',
    region: 'china',
    noteEn: 'Chinese indie maker and remote work community',
    noteZh: '聚焦独立开发、副业与远程工作的中文社区',
  },
  {
    key: 'sspai',
    name: '少数派 (sspai)',
    url: 'https://sspai.com/',
    category: 'china',
    region: 'china',
    noteEn: 'Efficiency app enthusiasts and in-depth product reviews',
    noteZh: '效率工具与软件爱好者的核心阵地，适合深度长文评测',
  },
  {
    key: 'jike',
    name: '即刻 (Jike)',
    url: 'https://web.okjike.com/',
    category: 'china',
    region: 'china',
    noteEn: 'Tight-knit Chinese indie founder and product circles',
    noteZh: '国内产品经理与独立开发者聚集的动态社交圈',
  },
  {
    key: 'juejin',
    name: '掘金 (Juejin)',
    url: 'https://juejin.cn/',
    category: 'china',
    region: 'china',
    noteEn: 'Technical articles, open-source intros, and developer reach',
    noteZh: '适合发布技术架构复盘、开源介绍与开发者推广',
  },
  {
    key: 'bilibili',
    name: 'B站 (Bilibili)',
    url: 'https://member.bilibili.com/',
    category: 'china',
    region: 'china',
    noteEn: 'Product walkthrough videos and devlog storytelling',
    noteZh: '适合发布演示视频、开发日志与功能教程',
  },
  {
    key: 'zhihu',
    name: '知乎 (Zhihu)',
    url: 'https://www.zhihu.com/',
    category: 'china',
    region: 'china',
    noteEn: 'Answer high-intent tool questions with long-tail search value',
    noteZh: '回答工具推荐与痛点问题，获取长期搜索流量',
  },
  {
    key: 'wechat-mp',
    name: '微信公众号',
    url: 'https://mp.weixin.qq.com/',
    category: 'china',
    region: 'china',
    noteEn: 'Owned launch announcement channel for updates and retention',
    noteZh: '发布正式上线文章、更新日志与沉淀老用户',
  },
];

export const ALL_LAUNCH_STATUSES: LaunchChannelStatus[] = [
  'planned',
  'submitted',
  'live',
  'skipped',
];

export const ALL_LAUNCH_CATEGORIES: LaunchChannelCategory[] = [
  'directory',
  'review',
  'community',
  'marketplace',
  'china',
  'custom',
];

export function createDefaultLaunchChannels(): ProjectLaunchChannel[] {
  return DEFAULT_LAUNCH_TEMPLATES.map((tpl) => ({
    id: `lc_${tpl.key}`,
    name: tpl.name,
    url: tpl.url,
    category: tpl.category,
    status: 'planned',
    listingUrl: '',
    notes: '',
    launchedAt: null,
    isDefault: true,
    isCustom: false,
  }));
}

export function resolveProjectLaunchChannels(project: ProjectItem): ProjectLaunchChannel[] {
  if (Array.isArray(project.launchChannels)) {
    return project.launchChannels;
  }
  return createDefaultLaunchChannels();
}

export function createChannelFromTemplate(tpl: LaunchPlatformTemplate): ProjectLaunchChannel {
  return {
    id: `lc_${tpl.key}_${Date.now().toString(36)}`,
    name: tpl.name,
    url: tpl.url,
    category: tpl.category,
    status: 'planned',
    listingUrl: '',
    notes: '',
    launchedAt: null,
    isDefault: Boolean(tpl.isDefault),
    isCustom: false,
  };
}

export function getDisplayHost(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function normalizePlatformKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
}

export function getChannelMonogram(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && /^[A-Za-z]/.test(parts[0]) && /^[A-Za-z]/.test(parts[1])) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}
