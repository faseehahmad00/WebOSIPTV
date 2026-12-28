/**
 * Audio and subtitle tracks: reading what the player reports, names to show and
 * switching. On the TV they come from the <video> element and, for subtitles inside a file,
 * from its media service (tvSubtitles.js); in the Simulator from hls.js.
 */

/** Codes of two and three letters. Intl.DisplayNames needs a newer browser than these TVs have */
const LANGUAGES = {
  Albanian: 'sq sqi alb',
  Arabic: 'ar ara',
  Bengali: 'bn ben',
  Bosnian: 'bs bos',
  Bulgarian: 'bg bul',
  Chinese: 'zh zho chi',
  Croatian: 'hr hrv',
  Czech: 'cs ces cze',
  Danish: 'da dan',
  Dutch: 'nl nld dut',
  English: 'en eng',
  Finnish: 'fi fin',
  French: 'fr fra fre',
  German: 'de deu ger',
  Greek: 'el ell gre',
  Hebrew: 'he heb',
  Hindi: 'hi hin',
  Hungarian: 'hu hun',
  Indonesian: 'id ind',
  Italian: 'it ita',
  Japanese: 'ja jpn',
  Korean: 'ko kor',
  Malay: 'ms msa may',
  Malayalam: 'ml mal',
  Norwegian: 'no nor nb nob',
  Persian: 'fa fas per',
  Polish: 'pl pol',
  Portuguese: 'pt por',
  Punjabi: 'pa pan',
  Romanian: 'ro ron rum',
  Russian: 'ru rus',
  Serbian: 'sr srp',
  Slovak: 'sk slk slo',
  Slovenian: 'sl slv',
  Spanish: 'es spa',
  Swedish: 'sv swe',
  Tamil: 'ta tam',
  Telugu: 'te tel',
  Thai: 'th tha',
  Turkish: 'tr tur',
  Ukrainian: 'uk ukr',
  Urdu: 'ur urd',
  Vietnamese: 'vi vie',
};

const NAME_BY_CODE = {};
Object.keys(LANGUAGES).forEach((name) => {
  LANGUAGES[name].split(' ').forEach((code) => {
    NAME_BY_CODE[code] = name;
  });
});

/** Name of a language code such as "en", "eng" or "en-US", '' when the stream does not tell it */
function languageName(code) {
  const text = String(code || '').trim();
  if (!text || /^(und|unknown|null|mul|mis|zxx|n\/a|-+|\d+)$/i.test(text)) return '';
  return NAME_BY_CODE[text.toLowerCase().split(/[-_]/)[0]] || text;
}

/** Adds a label to each track; tracks of the same language get their own name or a number. */
function withLabels(tracks) {
  const count = (list, value) => list.filter((other) => other === value).length;
  const languages = tracks.map((track) => languageName(track.language) || track.name || 'Track');
  const names = tracks.map((track) => track.name);
  return tracks.map((track, i) => {
    let label = languages[i];
    if (label === 'Track') label = `Track ${i + 1}`;
    else if (count(languages, label) > 1) {
      const ownName = names[i] && names[i] !== label && count(names, names[i]) === 1;
      label = ownName ? `${label} · ${names[i]}` : `${label} ${i + 1}`;
    }
    return { index: track.index, language: track.language || '', label };
  });
}

function toList(tracks) {
  return Array.prototype.slice.call(tracks || []);
}

function isSubtitle(track) {
  return track.kind === 'subtitles' || track.kind === 'captions';
}

/** The <video> element: `enabled` for audio, `mode` for subtitles unless the TV has its own */
function videoSource(video, tvSubtitles) {
  const audio = () => toList(video.audioTracks);
  const text = () => toList(video.textTracks);
  const describe = (track, index) => ({ index, language: track.language, name: track.label });
  const fromTv = () => tvSubtitles && tvSubtitles.read().length > 0;
  return {
    read: () => ({
      audio: withLabels(audio().map(describe)),
      text: withLabels(
        fromTv()
          ? tvSubtitles.read()
          : text()
              .map((track, index) => ({ ...describe(track, index), wanted: isSubtitle(track) }))
              .filter((track) => track.wanted)
      ),
    }),
    selected: () => {
      const playing = audio().findIndex((track) => track.enabled);
      const showing = text().findIndex((track) => isSubtitle(track) && track.mode === 'showing');
      return {
        audio: playing < 0 ? null : playing,
        text: fromTv() ? tvSubtitles.selected() : showing < 0 ? null : showing,
      };
    },
    select: (kind, index) => {
      if (kind === 'audio') {
        // LG: only one may be enabled, the others have to be switched off
        audio().forEach((track, i) => {
          track.enabled = i === index;
        });
        return;
      }
      if (fromTv()) {
        tvSubtitles.select(index);
        return;
      }
      text().forEach((track, i) => {
        if (isSubtitle(track)) track.mode = i === index ? 'showing' : 'disabled';
      });
    },
  };
}

function hlsSource(hls) {
  const describe = (track, index) => ({ index, language: track.lang, name: track.name });
  const orNull = (index) => (index >= 0 ? index : null);
  return {
    read: () => ({
      audio: withLabels(toList(hls.audioTracks).map(describe)),
      text: withLabels(toList(hls.subtitleTracks).map(describe)),
    }),
    selected: () => ({
      audio: orNull(hls.audioTrack),
      text: hls.subtitleDisplay ? orNull(hls.subtitleTrack) : null,
    }),
    select: (kind, index) => {
      if (kind === 'audio') {
        hls.audioTrack = index;
        return;
      }
      hls.subtitleDisplay = index != null;
      hls.subtitleTrack = index == null ? -1 : index;
    },
  };
}

/**
 * The track that fits an earlier choice. Another episode can number its tracks
 * differently, so the language counts. Undefined when there is none.
 */
function findChoice(tracks, choice) {
  const sameLanguage = tracks.filter((track) => track.language === choice.language);
  const same = sameLanguage.find((track) => track.index === choice.index);
  return same || (choice.language ? sameLanguage[0] : undefined);
}

/** Playback has to go on this long after switching the audio; some streams stop instead */
const SWITCH_CHECK_MS = 8000;

/**
 * Keeps the tracks of the open stream. `choices` holds what the user picked, also for
 * the next stream: pass the same object again.
 */
export function createTrackSelector({ choices = {}, onTracks, onRefused, tvSubtitles }) {
  let video = null;
  let source = null;
  let tracks = { audio: [], text: [] };
  let reported = '';
  let checkTimer = null;

  function report() {
    const selected = source ? source.selected() : { audio: null, text: null };
    const next = JSON.stringify([tracks, selected]);
    if (next === reported) return;
    reported = next;
    if (onTracks) onTracks({ ...tracks, selected });
  }

  function applyChoice(kind) {
    const choice = choices[kind];
    if (!choice) return;
    if (choice.off) {
      source.select(kind, null);
      return;
    }
    const track = findChoice(tracks[kind], choice);
    if (track && source.selected()[kind] !== track.index) source.select(kind, track.index);
  }

  /** Call now and then while a stream plays: a TV may report its tracks late. */
  function update() {
    if (!source) return;
    try {
      const next = source.read();
      ['audio', 'text'].forEach((kind) => {
        if (JSON.stringify(next[kind]) === JSON.stringify(tracks[kind])) return;
        tracks = { ...tracks, [kind]: next[kind] };
        applyChoice(kind);
      });
      report();
    } catch (_) {
      /* a stream without choices plays as it is */
    }
  }

  function open(nextVideo, hls) {
    video = nextVideo;
    source = hls ? hlsSource(hls) : videoSource(nextVideo, tvSubtitles);
    update();
  }

  function close() {
    clearTimeout(checkTimer);
    video = null;
    source = null;
    tracks = { audio: [], text: [] };
    report();
  }

  function checkAudio(index, before) {
    const startedAt = video.currentTime;
    clearTimeout(checkTimer);
    checkTimer = setTimeout(() => {
      if (!source || video.paused) return;
      const stuck = Math.abs(video.currentTime - startedAt) < 0.5;
      if (!stuck && source.selected().audio === index) return;
      delete choices.audio;
      if (before != null) source.select('audio', before);
      if (onRefused) onRefused('audio');
      report();
    }, SWITCH_CHECK_MS);
  }

  /** `kind` is 'audio' or 'text'. An index of null turns the subtitles off. */
  function select(kind, index) {
    if (!source) return;
    const track = tracks[kind].find((item) => item.index === index);
    if (!track && kind === 'audio') return;
    const before = source.selected().audio;
    try {
      source.select(kind, index);
      choices[kind] = track ? { index, language: track.language } : { off: true };
      if (kind === 'audio' && before !== index) checkAudio(index, before);
    } catch (_) {
      if (onRefused) onRefused(kind);
    }
    report();
  }

  return { open, update, close, select };
}
