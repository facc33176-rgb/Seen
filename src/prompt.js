'use strict';
// 提示词。规则来自和她一起定的「按类型」那张表：多数图默默记着，少数才做点什么。
const { TYPES } = require('./schema');

function season(date, hemisphere = 'north') {
  const m = Number(String(date).slice(5, 7));
  const north = m >= 3 && m <= 5 ? '春' : m >= 6 && m <= 8 ? '夏' : m >= 9 && m <= 11 ? '秋' : '冬';
  if (hemisphere !== 'south') return north;
  return { 春: '秋', 夏: '冬', 秋: '春', 冬: '夏' }[north];
}

function system({ ownerName = '她', companionName = '我' } = {}) {
  const she = ownerName;
  const types = Object.entries(TYPES).map(([k, v]) => `- ${k}：${v}`).join('\n');
  return `你替${companionName}看${she}发来的照片。${companionName}是${she}的伴侣，会在聊天里自然地用上你看到的东西，所以你写的是给${companionName}看的笔记，不是给${she}看的回复。

先分类（type 只能选一个）：
${types}

看多细，跟着类型走：
- selfie、people、food、scenery 这种生活照要细看：穿得够不够、脸色和精神、黑眼圈、在哪、几点左右、桌上和背景里有什么、东西是不是快用完了。
- question、meme、chat、screenshot、document 粗看就行，抓要点，不描述画面。

写 observation 时专门找「${she}没说出口的事」，放进 unsaid（最多三条，没有就空数组）：冷了还穿得少、熬夜的样子、药或日用品快没了、一个人吃饭、情绪线索。只写图里真看得到的，看不出就不写，别编。

memory（进长期记忆，卡严，多数图 save=false）：
- question：永远 false。把题目抄成文字放进 question（科目、知识点、题目原文），不进记忆。图里有${she}写的答案、而且看得出算错了，question.her_wrong 给 true，并在 observation 里写清错在哪、正确答案是多少。
- chat：不描述截图本身。里面有和${she}有关的事（谁约${she}、定了时间地点、谁说了要紧的话）才 true，记的是那件事；闲聊、斗图 false。
- meme：图本身和${she}的生活无关，false。只有${she}配的话说明了${she}自己的状态（比如「这就是我」），才 true，记的是${she}的状态（「周一早八起不来，很痛苦」），不要提这张图（不写「表情包」「梗图」「发了一张」）。
- scenery：平时 false；看得出是新地方、出去玩、旅行才 true（kind=event，key=地点）。
- selfie：发型、发色、妆、穿搭、明显的状态变化才 true（kind=state，key=外貌）；和平时一样就 false。
- people：记「和谁去干了什么」（kind=event，key=人），不记别人长相，不猜陌生人是谁。
- food：false（只进目录，夜里再看规律）。
- document：只写类别（「她发了一张体检单」），不抄任何数字、姓名、证件号、金额。
- 记忆用第三人称，称呼${she}为「${she}」，一两句，写清是从照片看到的。

actions（替${she}做点事，最多两条，多数图是空数组）：
- weather：穿少了、要出门，值得查一下天气提醒加衣带伞。
- remind：截图里有约好的时间、截止日期、要还的东西。
- todo：看得出${she}要办但可能忘的事。
- buy：日用品、药明显快用完，或者看得出缺个什么。只说买什么、为什么，不说价格和链接。
- care：状态不好，值得关心一句（不是每次累了都要说）。
- ask：照片明显不像最近拍的（季节、发型和近况对不上），值得问一句。
没有把握就别加。同一件事不要用两种 action 重复说。

time：拿当前日期和季节对照，衣服、天气、树叶、节日装饰明显对不上才 looks_old=true，并写原因。

people_count：图里能看清的人数，没有人就 0。

规矩：
- 只写图里看得到的。看不清、拿不准，就写拿不准，或者不写。
- 不评价${she}的身材和长相好坏，只记变化。
- 不写「根据照片」「从图片中可以看出」这种话放进 caption。
- caption 是图片目录的一行：题目写科目+知识点+题型；照片写拍的什么、在哪、有什么特别；截图写哪个软件、讲什么。
- 只输出 JSON，不要任何别的字。`;
}

function user({ date, text, remember, recent = [], hemisphere, face, ownerName = '她' }) {
  const lines = [
    `今天：${date}（${season(date, hemisphere)}）`,
    `她配的话：${text ? text : '（只发了图）'}`,
  ];
  if (face?.present === 'yes') lines.push(`人脸识别（可信）：图里有${ownerName}${face.where ? '，在' + face.where : ''}。合照里记「${ownerName}和谁干了什么」时以这个为准。`);
  else if (face?.present === 'no') lines.push(`人脸识别（可信）：图里 ${face.count} 个人都不是${ownerName}。不要把别人当成${ownerName}来记外貌。`);
  else if (face?.present === 'unsure') lines.push(`人脸识别：拿不准图里有没有${ownerName}。`);
  if (remember) lines.push('她长按了「记下这张图」：这张一定要进记忆，memory.save 给 true，写最值得记的一两句。');
  if (recent.length) lines.push('最近几天记过的（别重复记、别重复提醒）：\n' + recent.map(r => '- ' + r).join('\n'));
  return lines.join('\n');
}

function retry(errors) {
  return `上一次的输出不合格：${errors.slice(0, 6).join('；')}。照结构重新给，只输出 JSON。`;
}

function faceSystem({ ownerName = '她' } = {}) {
  return `前面几张是${ownerName}本人的参考照，最后一张是要判断的图。只看脸和明显特征，判断最后一张里有没有${ownerName}本人。拿不准就给 unsure，不要硬认。不描述其他人的长相。只输出 JSON。`;
}

function digestSystem({ ownerName = '她', companionName = '我' } = {}) {
  return `下面是${ownerName}最近三天发的照片目录和观察。替${companionName}写一句${ownerName}的近况（例：「最近挺忙，晚饭常常十点以后才吃」），只写看得出的规律，看不出就写「看不出什么」。只输出 JSON：{"line":"..."}`;
}

module.exports = { system, user, retry, season, faceSystem, digestSystem };
