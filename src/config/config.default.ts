import { MidwayAppInfo, MidwayConfig } from '@midwayjs/core';
import { join } from 'path';

export default (appInfo: MidwayAppInfo) => {
  const isLocal =
    process.env.NODE_ENV === 'local' || process.env.NODE_ENV === 'unittest';
  return {
    // use for cookie sign key, should change to your own and keep security
    keys: appInfo.name + '_1742034871993_6436',
    outputDir: appInfo.appDir + '/output',
    appDir: appInfo.appDir,
    imageShap: {
      detection: {
        // 用于 OpenCV 分析的图片最长边，越大越准但越慢
        maxDetectionEdge: 1600,
        // 候选文档必须占分析图的最小面积比例
        minDocumentAreaRatio: 0.05,
        // 高斯模糊核，必须是 >= 3 的奇数
        gaussianBlurKernelSize: 5,
        // Canny 双阈值，低阈值用于连接弱边缘
        cannyThreshold1: 50,
        cannyThreshold2: 150,
        // approxPolyDP 的周长比例，依次尝试得到四边形
        approxEpsilonRatios: [0.02, 0.01, 0.03, 0.04],
        // 无法拟合真实四边形时是否允许旋转矩形兜底
        allowMinAreaRectFallback: false,
        // Canny 未找到四边形时是否尝试 Otsu 阈值轮廓
        enableThresholdFallback: true,
      },
    },
    security: {
      csrf: {
        enable: false,
      },
    },
    session: {
      key: 'whale.sess',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      httpOnly: true,
      signed: true,
      overwrite: true,
      sameSite: 'lax',
    },
    egg: {
      port: 7001,
      hostname: '0.0.0.0',
    },
    middleware: ['logMiddleware', 'laneMiddleware', 'allMiddleware'],
    auth: {
      tokenSecret:
        process.env.AUTH_TOKEN_SECRET ||
        (isLocal ? 'local-only-change-this-auth-token-secret' : ''),
      tokenTtlSeconds: Number(process.env.AUTH_TOKEN_TTL_SECONDS || 7200),
    },
    weixinMiniProgram: {
      appid:
        process.env.WX_APP_ID ||
        process.env.WX_PAY_APP_ID ||
        'wxd1759a13d5977a28',
      appsecret: process.env.WX_APP_SECRET || '',
    },
    weixinOfficeServer: {
      appid:
        process.env.WX_OFFICE_APP_ID || process.env.WX_OFFICIAL_APP_ID || '',
      appsecret:
        process.env.WX_OFFICE_APP_SECRET ||
        process.env.WX_OFFICIAL_APP_SECRET ||
        '',
    },
    appAccessToken: {
      // 提前刷新，避免临界时间拿到即将失效的凭证
      refreshAheadSeconds: Number(
        process.env.WX_ACCESS_TOKEN_REFRESH_AHEAD_SECONDS || 300
      ),
    },
    adminLogin: {
      // 二维码生成后等待扫码的有效期
      pendingTtlSeconds: Number(
        process.env.ADMIN_LOGIN_PENDING_TTL_SECONDS || 5 * 60
      ),
      // 扫码登录成功后的 token 有效期，固定要求为 24 小时
      sessionTtlSeconds: Number(
        process.env.ADMIN_LOGIN_SESSION_TTL_SECONDS || 24 * 60 * 60
      ),
      miniProgramPage:
        process.env.ADMIN_LOGIN_MINIPROGRAM_PAGE || 'pages/welcome/welcome',
    },
    wxPay: {
      appId: process.env.WX_PAY_APP_ID || '',
      mchId: process.env.WX_PAY_MCH_ID || '',
      mchSerialNo: process.env.WX_PAY_MCH_SERIAL_NO || '',
      privateKeyPath: process.env.WX_PAY_PRIVATE_KEY_PATH || '',
      apiV3Key: process.env.WX_PAY_API_V3_KEY || '',
      notifyUrl: process.env.WX_PAY_NOTIFY_URL || '',
      refundNotifyUrl: process.env.WX_PAY_REFUND_NOTIFY_URL || '',
      h5ReturnUrl:
        process.env.WX_PAY_H5_RETURN_URL || 'https://www.whalepea.com/vip-pay',
      h5AppName: process.env.WX_PAY_H5_APP_NAME || '鲸鱼会员',
      h5AppUrl: process.env.WX_PAY_H5_APP_URL || 'https://www.whalepea.com/',
      platformCertPath: process.env.WX_PAY_PLATFORM_CERT_PATH || '',
      platformSerialNo: process.env.WX_PAY_PLATFORM_SERIAL_NO || '',
      apiBaseUrl:
        process.env.WX_PAY_API_BASE_URL || 'https://api.mch.weixin.qq.com',
      requestTimeoutMs: Number(process.env.WX_PAY_REQUEST_TIMEOUT_MS || 10000),
    },
    virtualPay: {
      offerId: process.env.WX_VIRTUAL_PAY_OFFER_ID || '1450699648',
      attach: 'pay-test',
      sandboxAppKey: process.env.WX_VIRTUAL_PAY_SANDBOX_APP_KEY || '',
      productionAppKey: process.env.WX_VIRTUAL_PAY_PRODUCTION_APP_KEY || '',
    },
    wechatMessagePush: {
      token: process.env.WX_MESSAGE_PUSH_TOKEN || 'whalepea_wx_message',
      encodingAesKey:
        process.env.WX_MESSAGE_PUSH_ENCODING_AES_KEY ||
        'AJK7hBbpoHjMuLiiFPCkgrmnWEo3O50NaoB6oiQbCqf',
    },
    qwen: {
      appkey: process.env.QWEN_APP_KEY || '',
    },
    /**
     * 请求体大小限制。
     * html_to_pdf / html_to_doc 会在 body 里内联大段 HTML（常含 base64 图片），
     * 默认 1mb 会直接抛 PayloadTooLargeError，这里放宽到 50mb。
     */
    bodyParser: {
      jsonLimit: '50mb',
      formLimit: '50mb',
      textLimit: '50mb',
    },
    python: {
      bin: 'python3',
    },
    playwright: {
      // Playwright 浏览器缓存根目录，对应 PLAYWRIGHT_BROWSERS_PATH
      // 留空时使用 Playwright 系统默认目录，也可在 /config/config.json 中覆盖
      browsersPath: process.env.PLAYWRIGHT_BROWSERS_PATH || '',
    },
    /**
     * 教育政策新闻采集（deepagents + playwright）
     */
    eduNews: {
      // 定时任务开关，本地默认关闭，线上默认打开
      enabled: true,
      // 注意：采集站点地址不在这里配置，写在 NewsService 的 system prompt 里
      // 每个站点列表页取多少条
      fetchLimit: 20,
      // 每轮最多打开多少个详情页（三个站点合计）
      maxFetchPerRun: 30,
      // 每轮最多入库多少条
      maxSavePerRun: 15,
      // 无头模式
      headless: true,
      // 浏览器启动参数
      launchArgs: ['--no-sandbox', '--disable-dev-shm-usage'],
      // 单页超时
      timeout: 30000,
      // 一轮 agent 执行的软超时
      runTimeoutMs: 600000,
      // 图片上传到 OSS 的目录
      ossFolder: 'edu-news/',
      // 模型，复用 deepseek 配置
      model: 'deepseek-chat',
      baseUrl: 'https://api.deepseek.com/v1',
      // 非 local 环境每天最多手动刷新 2 次，local 不限次数
      refreshDailyLimit: 2,
      // 手动刷新的按天调用凭证，相对项目根目录（logs/ 已在 .gitignore 里）
      refreshRecordFile: 'logs/edu-news-refresh.txt',
    },

    upload: {
      // mode: UploadMode, 默认为file，即上传到服务器临时目录，可以配置为 stream
      mode: 'file',
      // fileSize: string, 最大上传文件大小，默认为 10mb
      fileSize: '10mb',
      // whitelist: string[]，文件扩展名白名单
      whitelist: [
        '.jpg',
        '.jpeg',
        '.png',
        '.gif',
        '.bmp',
        '.wbmp',
        '.webp',
        '.pdf',
        '.svg',
      ],
      // tmpdir: string，上传的文件临时存储路径
      tmpdir: join(appInfo.appDir + '/output', 'midway-upload-files'),
      // cleanTimeout: number，上传的文件在临时目录中多久之后自动删除，默认为 5 分钟
      cleanTimeout: 5 * 60 * 1000,
      // base64: boolean，设置原始body是否是base64格式，默认为false，一般用于腾讯云的兼容
      base64: false,
      // 仅在文件上传接口解析 multipart body，避免扫描普通请求
      match: /^\/api\/(?:file\/upload|exam\/help_check)(?:\/|$)/,
    },
    sequelize: {
      dataSource: {
        default: {},
      },
    },
  } as MidwayConfig;
};
