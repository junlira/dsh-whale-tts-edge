/**
 * 音色性别判定（「只用女声」过滤用）。
 *
 * 只排除**明确**是男声的音色：名字/描述里带「男声/男音/男性」或 `gender: Male`。
 * 判断不出来的（DeepSeek 的 stella/tide、豆包的 Vivi 等）一律保留 —— 宁可多留
 * 一个未知音色，也不要把用户想用的删掉。
 */
const FEMALE_PATTERN = /female|女声|女音|女性|少女|御姐/i;
const MALE_PATTERN = /男声|男音|男性|男嗓|\bmale\b/i;
/** true = 可以留在「只用女声」的列表里。 */
export function isFemaleVoice(voice) {
    if (voice.gender === 'Female')
        return true;
    if (voice.gender === 'Male')
        return false;
    const text = `${voice.label ?? ''} ${voice.description ?? ''}`;
    if (FEMALE_PATTERN.test(text))
        return true;
    if (MALE_PATTERN.test(text))
        return false;
    return true;
}
