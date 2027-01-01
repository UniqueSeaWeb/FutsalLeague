-- コートの名前。コート1から順に並べたJSONの配列で、空文字か要素がないコートは番号で示す
ALTER TABLE tournaments ADD COLUMN court_names TEXT NOT NULL DEFAULT '[]';
