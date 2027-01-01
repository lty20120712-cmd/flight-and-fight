/*
 * 编辑器的三张模板：游戏里现在能直接选的经典地图、小型、巨大。
 * 小型、巨大直接取自 game/js/maps.js 的自带地图，游戏里换了布局，这里跟着变。
 * 经典地图在游戏里不是按方格画的，这里是它的方格版：编号、跑道、虚线、撞击点、特殊格都和原版一样，只是画法不同。
 * 模板不存进 editor/maps/，不能改也不能删；在模板上动手，编辑器会另建一张新地图。
 */
(function (make) { if (typeof module === 'object' && module.exports) module.exports = make(require('../game/js/maps.js')); else window.EDITOR_TEMPLATES = make(window.FXQ.Maps); })(function (Maps) {
  'use strict';
  const CLASSIC = {"format":"faf-map","v":1,"editor":"1.2.5","name":"经典地图","ring":[[14,11],[13,11],[12,11],[12,12],[12,13],[12,14],[12,15],[11,15],[10,15],[9,15],[8,15],[7,15],[6,15],[6,14],[6,13],[6,12],[5,12],[4,12],[3,12],[2,12],[2,11],[2,10],[2,9],[2,8],[2,7],[2,6],[3,6],[4,6],[5,6],[5,5],[5,4],[5,3],[5,2],[6,2],[7,2],[8,2],[9,2],[10,2],[11,2],[11,3],[11,4],[11,5],[12,5],[13,5],[14,5],[15,5],[15,6],[15,7],[15,8],[15,9],[15,10],[15,11]],"gap":3,"first":{"red":1,"blue":14,"yellow":27,"green":40},"lanes":{"red":[[14,8],[13,8],[12,8],[11,8],[10,8],[9,8]],"blue":[[9,14],[9,13],[9,12],[9,11],[9,10],[9,9]],"yellow":[[3,9],[4,9],[5,9],[6,9],[7,9],[8,9]],"green":[[8,3],[8,4],[8,5],[8,6],[8,7],[8,8]]},"takeoff":{"red":[14,12],"blue":[5,14],"yellow":[3,5],"green":[12,3]},"hangar":{"red":[14,14],"blue":[2,14],"yellow":[2,2],"green":[14,2]},"fly":{"red":[17,29],"blue":[30,42],"yellow":[43,3],"green":[4,16]},"cards":[10,23,36,49],"shops":[],"count":{"chests":2,"shops":3},"fair":{"4":{"games":3000,"mode":"classic","rates":{"red":0.253,"blue":0.246,"yellow":0.26,"green":0.241}}}};
  const rec = (uid, file, names, classic) => {
    const { id, cross, name, fair, ...m } = Maps.parse(file);
    return { uid, tpl: true, classic, names, name, updated: 0, step: 2, cells: m.ring.slice(), m, file: JSON.parse(Maps.stringify({ ...m, name, fair })) };
  };
  return [
    rec('tplclassic', CLASSIC, ['经典地图', 'Classic Map'], true),
    ...Maps.builtin().map((m, k) => rec('tplbuiltin' + k, JSON.parse(Maps.stringify(m)), Maps.label(m))),
  ];
});
