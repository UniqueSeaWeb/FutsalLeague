/** フロントエンドとバックエンドで共有する型定義 */

/** preparing: 準備中（メンバー登録のみ可） / active: 開催中 / finished: 終了（参加者は閲覧のみ） */
export type TournamentStatus = 'preparing' | 'active' | 'finished';

export interface Tournament {
  id: string;
  name: string;
  /** 開催日 YYYY-MM-DD */
  /** 開催日。未定なら空文字 */
  heldOn: string;
  status: TournamentStatus;
  /** 以下は対戦表の設定。時刻は 0:00 からの経過分 */
  startMin: number;
  endMin: number;
  /** 試合のコート番号1から順の名前。件数がコート数になる */
  courtNames: string[];
  matchMinutes: number;
  intervalMinutes: number;
  /** データが更新されるたびに増える番号 */
  revision: number;
}

/** 大会に参加する1チーム。名前は大会ごとに保持するので、部署名が変わっても過去の記録は変わらない */
export interface Entry {
  id: string;
  name: string;
  /** 途中棄権 */
  withdrawn: boolean;
}

export interface Member {
  id: string;
  entryId: string;
  name: string;
}

export interface Match {
  id: string;
  court: number;
  startMin: number;
  durationMin: number;
  homeEntryId: string;
  awayEntryId: string;
  finished: boolean;
}

export interface Goal {
  id: string;
  matchId: string;
  /** 得点が加算されるチーム。オウンゴールの場合も「加点される側」 */
  entryId: string;
  /** オウンゴール、または得点者不明のときは null */
  memberId: string | null;
  ownGoal: boolean;
}

export interface TournamentDetail {
  tournament: Tournament;
  entries: Entry[];
  members: Member[];
  matches: Match[];
  goals: Goal[];
}

export interface TournamentSummary {
  id: string;
  name: string;
  /** 開催日。未定なら空文字 */
  heldOn: string;
  status: TournamentStatus;
  entryCount: number;
  /** 終了した大会の優勝チーム（同率の場合は「、」区切り） */
  champion: string | null;
}

export interface MatchInput {
  court: number;
  startMin: number;
  durationMin: number;
  homeEntryId: string;
  awayEntryId: string;
}

/** コートの変更。from は変更前の名前で、追加したコートは null */
export interface CourtInput { name: string; from: string | null }

export interface ScheduleInput {
  startMin: number;
  endMin: number;
  matchMinutes: number;
  intervalMinutes: number;
  matches: MatchInput[];
  /** 途中からの組み直しで、この時刻より前に始まる試合を残す。最初から作るときは null */
  keepBefore: number | null;
  /** 組み直しの際に残した試合。保存までに増減していたら保存を拒否する */
  keptMatchIds: string[];
}
