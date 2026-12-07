const physical = '攻撃 見切り 弱点特効 超会心 挑戦者';
const element = '火属性攻撃強化 水属性攻撃強化 雷属性攻撃強化 氷属性攻撃強化 龍属性攻撃強化 会心撃【属性】 弱点特効【属性】';
const edge = '匠 業物 達人芸 剛刃研磨 砥石使用高速化 天衣無崩';
const guard = 'ガード性能 ガード強化 攻めの守勢 煽衛';
const wire = '翔蟲使い 風纏 狂竜症【翔】';
const stamina = '体術 スタミナ急速回復 ランナー';
const status = '毒属性強化 麻痺属性強化 睡眠属性強化 爆破属性強化 攻勢 状態異常確定蓄積 蓄積時攻撃強化';
const comfort = '回避距離ＵＰ 回避性能 気絶耐性 精霊の加護 顕如盤石 剛心 緩衝 ひるみ軽減';
const ammo = '装填速度 反動軽減 装填拡張 弾丸節約 ブレ抑制 弾導強化 チューンアップ';
const shots = '通常弾・連射矢強化 貫通弾・貫通矢強化 散弾・拡散矢強化';
const elementalBuild = element + ' 連撃 業鎧【修羅】 血氣覚醒 伏魔響命 龍気変換 激昂 狂竜症【蝕】';

const weapons = {
  大剣: [
    ['溜め斬り・抜刀型', '集中 冰気錬成 納刀術 抜刀術【技】 抜刀術【力】'],
    ['カウンター・鉄蟲糸技', wire + ' 逆襲 攻めの守勢'],
    ['属性・流斬り運用', element + ' 連撃 ' + status],
  ],
  太刀: [
    ['特殊納刀・カウンター', '納刀術 冰気錬成 ' + wire],
    ['属性・状態異常型', element + ' 連撃 ' + status],
  ],
  片手剣: [
    ['斬撃・手数型', element + ' 連撃 ' + status],
    ['盾攻撃・味方支援', 'ＫＯ術 スタミナ奪取 広域化 早食い 満足感 アイテム使用強化 キノコ大好き'],
    ['鉄蟲糸技', wire],
  ],
  双剣: [
    ['属性・手数型', elementalBuild],
    ['鬼人化・スタミナ管理', stamina + ' 狂化 奮闘 天衣無崩 鋼殻の恩恵 体力回復量ＵＰ'],
    ['螺旋斬・鉄蟲糸技', wire],
    ['状態異常型', status],
  ],
  ハンマー: [
    ['溜め攻撃・気絶狙い', '集中 ＫＯ術 スタミナ奪取 チャージマスター ' + wire],
    ['属性の手数型', element + ' 連撃 業鎧【修羅】'],
  ],
  狩猟笛: [
    ['演奏・鉄蟲糸技', '笛吹き名人 ＫＯ術 スタミナ奪取 激励 ' + wire],
    ['属性・鉄蟲糸響打', elementalBuild],
    ['回復旋律を活かす型', '体力回復量ＵＰ 血氣 回復速度'],
  ],
  ランス: [
    ['ガード・反撃', guard + ' ' + wire],
    ['連続突き・属性型', element + ' 連撃 ' + status],
  ],
  ガンランス: [
    ['砲撃・フルバースト', '砲術 砲弾装填 闇討ち 天衣無崩 合気 ' + wire],
    ['ガード・距離調整', guard + ' 回避距離ＵＰ'],
    ['斬撃型', physical + ' ' + element + ' 連撃'],
  ],
  スラッシュアックス: [
    ['変形・高出力状態', '高速変形 強化持続 集中 ' + wire],
    ['属性・状態異常型', elementalBuild + ' ' + status],
    ['回避・接近', '回避距離ＵＰ 回避性能 刃鱗磨き 巧撃'],
  ],
  チャージアックス: [
    ['変形・ビン管理', '高速変形 砲弾装填 集中 強化持続'],
    ['榴弾ビン・ガード反撃', '砲術 ＫＯ術 ' + guard + ' ' + wire],
    ['強属性ビン・斧強化', elementalBuild + ' 天衣無崩'],
  ],
  操虫棍: [
    ['エキス維持・空中の立ち回り', '強化持続 体術 スタミナ急速回復 ' + wire],
    ['属性・状態異常型', elementalBuild + ' ' + status],
  ],
  ライトボウガン: [
    ['取り回し・速射', ammo + ' 速射強化 回避距離ＵＰ'],
    ['主力弾に合わせる', shots + ' ' + element + ' 連撃 伏魔響命 砲術 特殊射撃強化 ＫＯ術'],
  ],
  ヘビィボウガン: [
    ['取り回し・シールド', ammo + ' ' + guard + ' 回避距離ＵＰ'],
    ['主力弾に合わせる', shots + ' ' + element + ' 連撃 伏魔響命 砲術 特殊射撃強化 集中 ＫＯ術'],
  ],
  弓: [
    ['溜め段階・スタミナ管理', '弓溜め段階解放 集中 狂化 奮闘 天衣無崩 刃鱗磨き ' + stamina],
    ['矢種・属性に合わせる', shots + ' ' + elementalBuild + ' チャージマスター 弾導強化'],
  ],
};
const ranged = new Set(['弓','ライトボウガン','ヘビィボウガン']);

export function recommendedSkills(weaponType, skills) {
  const catalog = new Map(skills.map(skill => [skill.name, skill]));
  const seen = new Set();
  return [
    ...(weapons[weaponType] ?? []),
    ['物理・会心の汎用候補', physical],
    ...(ranged.has(weaponType) ? [] : [['斬れ味の維持', edge]]),
    ['生存・快適さの補助', comfort],
  ].flatMap(([label, names]) => {
    const entries = names.split(' ').flatMap(name => {
      if (seen.has(name) || !catalog.has(name)) return [];
      seen.add(name);
      return [catalog.get(name)];
    });
    return entries.length ? [{label, skills: entries}] : [];
  });
}
