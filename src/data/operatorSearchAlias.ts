// 同一汉字只需收录一次；多音字按干员名发音覆盖。
const readings = `
折zhe 桠ya 艾ai 丝si 黛dai 尔er 幽you 灵ling 鲨sha 野ye 鬃zong 慕mu 斯si 角jiao 峰feng 灰hui
喉hou 深shen 靛dian 卡ka 达da 摆bai 渡du 人ren 夏xia 栎li 杰jie 克ke 霜shuang 叶ye 拜bai 松song
褐he 果guo 烈lie 陨yun 星xing 拉la 普pu 兰lan 德de 地di 折zhe 光guang 蓝lan 毒du 泡pao 莎suo
草cao 雪xue 猎lie 砾li 复fu 奏zou 奥ao 塔ta 哈ha 洛luo 云yun 迹ji 蛇she 屠tu 箱xiang 波bo
登deng 可ke 承cheng 曦xi 格ge 雷lei 伊yi 锡xi 宴yan 桥qiao 矩ju 极ji 瑰gui 盐yan 真zhen 理li
铸zhu 铁tie 源yuan 安an 哲zhe 车che 尼ni 涅nie 利li 乌wu 啾jiu 海hai 沫mo 旅lv 骨gu 风feng
絮xu 耶ye 初chu 巡xun 蒂di 瑕xia 忍ren 冬dong 伺si 夜ye 水shui 灯deng 心xin 空kong 弦xian 吉ji
桑sang 罗luo 比bi 菈la 有you 历li 阵zhen 锐rui 枪qiang 芬fen 凯kai 瑟se 琳lin 盟meng 约yue 辅fu
助zhu 干gan 员yuan 丸wan 至zhi 简jian 佳jia 青qing 枳zhi 黑hei 键jian 雅ya 法fa 赫he 维wei 温wen
流liu 明ming 余yu 森sen 蚺ran 知zhi 归gui 溟ming 月yue 远yuan 牙ya 玛ma 恩en 纳na 涤di 火huo
西xi 白bai 斥chi 罪zui 霍huo 山shan 淬cui 羽yu 默mo 莺ying 仇qiu 异yi 客ke 洁jie 莉li 娜na
华hua 寒han 檀tan 纯chun 烬jin 怒nu 潮chao 凛lin 丽li 妮ni 棘ji 刺ci 黍shu 佩pei 圣sheng 聆ling
御yu 银yin 歌ge 蕾lei 娅ya 薇wei 铃ling 贝bei 内nei 多duo 亚ya 迷mi 迭die 香xiang 隐yin 来lai
希xi 塞sai 溯su 老lao 鲤li 露lu 暴bao 躁zao 皮pi 鸿hong 焰yan 尾wei 冻dong 河he 阿a 米mi
引yin 烛zhu 煌huang 浊zhuo 莱lai 门men 耀yao 骑qi 士shi 临lin 荒huang 芜wu 酒jiu 神shen 逻luo 各ge
言yan 芙fu 遥yao 魔mo 王wang 史shi 特te 锏jian 机ji 械xie 师shi 夕xi 缪miu 赛sai 思si 帕pa
赤chi 刃ren 霄xiao 陈chen 假jia 日ri 威wei 龙long 什shi 戴dai 仁ren 图tu 重chong 岳yue 令ling 年nian
林lin 望wang 左zuo 乐le 熊xiong 斩zhan 业ye 司si 霆ting 惊jing 蛰zhe 琅lang 诗shi 怀huai 百bai 炼lian
嘉jia 缇ti 笛di 推tui 进jin 之zhi 琴qin 柳liu 号hao 澄cheng 闪shan 傀kui 影ying 缄jian 萨sa 予yu
愿yuan 早zao 国guo 度du 止zhi 颂song 新xin 能neng 天tian 使shi 菲fei 梅mei 莫mo 提ti 马ma 塑su
送song 葬zang 信xin 仰yang 搅jiao 拌ban 衡heng 托tuo 电dian 弧hu 纶lun 泥ni 岩yan 弑shi 君jun 者zhe
苇wei 死si 芒mang 丰feng 珊shan 麦mai 伦lun 萝luo 响xiang 石shi 刻ke 俄e 柏bo 谬miu 因yin 嵯cuo 峨e
麒qi 麟lin 刀dao 川chuan 祥xiang 子zi 结jie 城cheng 狐hu 梓zi 截jie 镜jing 匠jiang
`;
const pinyin = new Map(readings.trim().split(/\s+/).map(pair => [pair[0], pair.slice(1)]));
export const OPERATOR_SLANG_ALIASES: Readonly<Record<string, string>> = {
  '华法琳': 'ff0 ffo 华法林 血魔',
  '史尔特尔': '42 42姐 奶奶',
  '艾雅法拉': '小羊 术羊 火山羊 xy xiaoyang',
  '纯烬艾雅法拉': '奶羊 异羊 异格小羊 ny naiyang',
  '塞雷娅': '塞爹 塞妈 钙质化 sd saidie',
  '玛恩纳': '叔叔 老玛 马头 ss shushu',
  '逻各斯': 'logos 罗哥 女妖 lgs',
  '浊心斯卡蒂': '红蒂 异蒂 sp蒂',
  '斯卡蒂': '蒂蒂 虎鲸',
  '归溟幽灵鲨': '归鲨 异鲨 sp鲨',
  '幽灵鲨': '鲨鲨 修女',
  '涤火杰西卡': '盾猫 炮猫 富婆 异杰西卡 猫猫',
  '耀骑士临光': '耀光 异临光 nrt',
  '荒芜拉普兰德': '荒拉 异拉 拉狗 异拉狗',
  '拉普兰德': '拉狗',
  '引星棘刺': '异棘刺 星棘 炼金棘刺',
  '棘刺': '海胆',
  '烛煌': '火煌 异煌',
  '煌': '大猫 煌喵',
  '圣聆初雪': '异初雪 圣初雪',
  '怒潮凛冬': '异凛冬 丢人熊',
  '维娜·维多利亚': '王维娜 异推王 维娜',
  '推进之王': '推王 tw',
  '凛御银灰': '异银灰 异银 银灰 yh yinhui',
  '银灰': '真银斩 老银灰 银老板',
  '淬羽赫默': '异赫默 赫默',
  '承曦格雷伊': '电狗 异格雷伊 格雷伊',
  '历阵锐枪芬': '异芬 芬',
  '溯光星源': '异星源',
  '缪尔赛思': '缪缪 mumu 水滴',
  '霍尔海雅': '雅雅 羽蛇',
  '真言': '大姨',
  '娜仁图亚': '红狼 大姨',
  '安洁莉娜': '洁哥',
  '予愿安洁莉娜': '异洁 异安洁 洁哥',
  '铃兰': '小狐狸 狐狸 我们的光',
  '迷迭香': '小猫 香香',
  '鸿雪': '打字机',
  '艾丽妮': '小鸟 审判官',
  '乌尔比安': '三队长 深海爹',
  '歌蕾蒂娅': '二队长 剑鱼',
  '蕾缪安': '姐姐 轮椅姐',
  '帕拉斯': '牛牛 酒牛',
  '锏': '黑骑士',
  '赫拉格': '老爷子 将军',
  '山': '白虎 老虎',
  '夜莺': '白恶魔 鸟笼',
  '阿米娅': '兔兔 驴 amiya',
  '可露希尔': '奸商 closure',
  '机械师': 'mechanist',
  'Mon3tr': 'm3 mon3tr',
  '凯尔希': 'kex 老女人 m3',
  '凯尔希·思衡托': '异凯 思衡托',
  '“暴躁铁皮”': '大丑 暴躁铁皮 铁皮 dc dachou',
  '盟约·辅助干员': 'pith 辅助干员',
  'Miss.Christine': '黑猫 猫 克里斯汀 christine',
  '诗怀雅': '大小姐 shy shihuaiya',
  '琳琅诗怀雅': '异怀雅 水怀雅',
  '百炼嘉维尔': '水嘉 嘉维尔',
  '罗比菈塔': '罗比 lb luobi',
  '砾': 'ml li',
  '蛇屠箱': '龟龟',
  '老鲤': '鲤鱼',
  '旅骨': '骸骨',
  '黍': '黍姐 六姐',
  '余': '小弟 余弟',
  '令': '令姐 三姐 大龙',
  '重岳': '大哥 dg dage',
  '望': '二哥',
  '年': '年宝',
  '左乐': '小左 少卿',
  '维什戴尔': 'ew 维神 异w wsde',
  'W': '蟑螂',
  '赤刃明霄陈': '火陈 异格陈 新陈 hc huochen',
  '假日威龙陈': '水陈 sc shuichen',
  '陈': '老陈 lc laochen',
  '缄默德克萨斯': '异德 快活德 德狗 yd yide',
  '麒麟R夜刀': '夜刀 快活刀 怪猎夜刀 yd yedao',
  '新约能天使': '异能 新能 圣能 xnts',
  '能天使': '阿能 苹果派 an aneng',
  '菲亚梅塔': '肥鸭 苦难陈述者',
  '莫斯提马': '小莫 蓝天使',
  '刻俄柏': '小刻 傻狗 哒哒哒',
  '泥岩': '大锤',
  '伊芙利特': '小火龙 xhl',
  '澄闪': '粉毛 猪猪',
  '号角': '白狼',
  '风笛': '笛子',
  '星熊': '鬼姐 电风扇',
  '斩业星熊': '异星熊 斩星熊',
  '司霆惊蛰': '异惊蛰 雷神',
  '焰狐龙梓兰': '异梓兰 梓兰',
  '伊内丝': 'yns 14',
  '阿斯卡纶': 'askl',
  '提丰': 'tf',
  '塑心': 'sx 阿尔图罗',
  '圣约送葬人': '圣葬 sz shengzang',
  '信仰搅拌机': '搅拌机 帕特里奇昂',
  '焰影苇草': '苇草 异苇草 wc weicao',
  '多萝西': '地雷姐',
  '麦哲伦': '企鹅',
  '傀影': '猫猫头',
  '死芒': '香蕉姐',
  '闪灵': '剑圣',
  '林': '林雨霞 鼠鼠',
  '丰川祥子': '祥子 大祥老师 sakiko xj',
  '结城理': 'p3 makoto jcl',
  '玛露西尔': '马鹿 迷宫饭 marcille',
  '灰烬': 'ash',
  '艾拉': 'ela',
  '电弧': 'radian',
  '莫菲丝': 'mfs mofeisi',
  '截云': 'jy jieyun',
  '镜匠': 'jj jingjiang',
};

export function buildOperatorSearchIndex(name: string, charId: string, extra = ''): string {
  const unquoted = name.replace(/[“”"‘’']/g, '');
  const syllables = [...unquoted].filter(c => /[\p{L}\p{N}]/u.test(c)).map(c => pinyin.get(c) ?? c);
  const slang =
    (Object.hasOwn(OPERATOR_SLANG_ALIASES, name) ? OPERATOR_SLANG_ALIASES[name] : '')
    || (Object.hasOwn(OPERATOR_SLANG_ALIASES, unquoted) ? OPERATOR_SLANG_ALIASES[unquoted] : '')
    || (Object.hasOwn(OPERATOR_SLANG_ALIASES, `“${unquoted}”`) ? OPERATOR_SLANG_ALIASES[`“${unquoted}”`] : '');
  const charSuffix = charId.replace(/^char_\d+_/, '');
  const core = [name, charSuffix, syllables.join(''), syllables.map(s => s[0]).join(''), unquoted, slang]
    .join(' ')
    .toLowerCase();
  const trimmedExtra = extra.trim().toLowerCase();
  return trimmedExtra ? `${core}\n${trimmedExtra}` : core;
}

export function matchesOperatorQuery(searchIndexText: string, rawQuery: string, charId = ''): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const nl = searchIndexText.indexOf('\n');
  const head = nl >= 0 ? searchIndexText.slice(0, nl) : searchIndexText;
  const headTokens = head.split(/\s+/).filter(Boolean);
  const nameLower = headTokens[0] ?? '';
  const normalizedCharId = charId.trim().toLowerCase();
  return q.split(/\s+/).every(token => {
    if (token.startsWith('char_')) {
      return normalizedCharId ? normalizedCharId.includes(token) : searchIndexText.includes(token);
    }
    if (/^\d+$/.test(token)) {
      return headTokens.includes(token)
        || new RegExp(`(?:^|[^0-9])${token}(?:[^0-9]|$)`).test(nameLower);
    }
    return searchIndexText.includes(token);
  });
}
