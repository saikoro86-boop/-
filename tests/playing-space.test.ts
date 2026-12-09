import { test } from "node:test";
import assert from "node:assert/strict";
import { isPlayingSpace, isTennisCourt } from "../src/courts/kashikan";

test("コート・球技場・運動場などは、プレーする場所として残す", () => {
  for (const court of ["コートA", "第1コート", "庭球場", "球技場", "多目的運動場", ""]) {
    assert.equal(isPlayingSpace({ court }), true, court);
  }
});

test("会議室・更衣室・ホールなどの「部屋」は除く", () => {
  for (const court of ["会議室1", "研修室", "トレーニング室", "控室", "更衣室", "和室", "調理室", "視聴覚室", "ホール", "ロビー", "倉庫"]) {
    assert.equal(isPlayingSpace({ court }), false, court);
  }
});

test("名前の途中に部屋の語があっても除く(前後に別の文字があっても)", () => {
  assert.equal(isPlayingSpace({ court: "第2会議室(南)" }), false);
});

test("isTennisCourt は isPlayingSpace と同じ判定", () => {
  assert.equal(isTennisCourt({ facility: "x", court: "コートB", slots: [] }), true);
  assert.equal(isTennisCourt({ facility: "x", court: "会議室", slots: [] }), false);
});
