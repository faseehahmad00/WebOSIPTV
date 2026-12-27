import { useEffect, useMemo, useRef, useState } from 'react';
import ScreenHeader from '../components/ScreenHeader';
import { createPlayerController } from '../player/html5';
import { focusFirst } from '../navigation/focus';
import { detectUrlKind, sanitizeText } from '../player/diagnostics';
import { toast } from '../components/Toast';
import './PlaybackTest.css';

const SAMPLE_MP4 = 'https://media.w3.org/2010/05/sintel/trailer.mp4';
const SAMPLE_TS =
  'https://test-streams.mux.dev/x36xhzz/url_0/url_462/193039199_mp4_h264_aac_hd_7.ts';
const SAMPLE_HLS =
  'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

function buildErrorText(error) {
  if (!error) return 'Unknown playback error';
  return sanitizeText(error);
}

export default function PlaybackTest({ client, onBack }) {
  const controllerRef = useRef(null);
  const [diagnostics, setDiagnostics] = useState({
    entries: [],
    context: { url: '', urlKind: 'unknown', playerType: 'unknown', live: false },
  });
  const [loadingVod, setLoadingVod] = useState(true);
  const [xtreamSample, setXtreamSample] = useState(null);
  const [xtreamError, setXtreamError] = useState('');
  const [activeLabel, setActiveLabel] = useState('');

  useEffect(() => {
    focusFirst();
    controllerRef.current = createPlayerController({
      onBuffering: () => {},
      onDiagnostics: (next) => setDiagnostics(next),
      onError: (message) => toast(sanitizeText(message || 'Playback error'), 'error'),
    });

    return () => {
      try {
        controllerRef.current?.close();
      } catch (_) {
        /* ignore */
      }
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadXtreamSample() {
      setLoadingVod(true);
      setXtreamError('');
      try {
        const categories = await client.getVodCategories();
        const firstCategory = Array.isArray(categories) && categories.length ? categories[0] : null;
        const streams = await client.getVodStreams(firstCategory ? firstCategory.category_id : '');
        const firstStream = Array.isArray(streams) && streams.length ? streams[0] : null;
        if (!firstStream) throw new Error('No VOD streams available');
        const ext =
          firstStream.container_extension ||
          firstStream.stream_type ||
          'mp4';
        const candidates = client.movieUrlCandidates
          ? client.movieUrlCandidates(firstStream.stream_id, ext)
          : [client.movieUrl(firstStream.stream_id, ext)];
        if (!cancelled) {
          setXtreamSample({
            title: firstStream.name || 'Xtream VOD sample',
            url: candidates[0],
            candidates,
          });
        }
      } catch (error) {
        if (!cancelled) setXtreamError(buildErrorText(error));
      } finally {
        if (!cancelled) setLoadingVod(false);
      }
    }

    loadXtreamSample();
    return () => {
      cancelled = true;
    };
  }, [client]);

  async function runTest(label, url, opts = {}) {
    const controller = controllerRef.current;
    if (!controller) return;
    setActiveLabel(label);
    try {
      controller.close();
    } catch (_) {
      /* ignore */
    }
    try {
      await controller.open(url, {
        live: false,
        hls: !!opts.hls,
        timeoutMs: opts.timeoutMs || 18000,
      });
      toast(`${label} started`, 'success');
    } catch (error) {
      toast(`${label}: ${buildErrorText(error)}`, 'error');
    }
  }

  const tests = useMemo(() => {
    const items = [
      { id: 'mp4', label: 'Known-good MP4', url: SAMPLE_MP4, hls: false },
      { id: 'ts', label: 'Known-good TS', url: SAMPLE_TS, hls: false },
      { id: 'hls', label: 'HLS playlist', url: SAMPLE_HLS, hls: true },
    ];
    if (xtreamSample) {
      items.push({
        id: 'xtream',
        label: `Xtream VOD: ${xtreamSample.title}`,
        url: xtreamSample.url,
        hls: detectUrlKind(xtreamSample.url) === 'hls',
      });
    }
    return items;
  }, [xtreamSample]);

  const latest = diagnostics.entries || [];
  const context = diagnostics.context || {};

  return (
    <div className="screen">
      <ScreenHeader
        title="Playback Test"
        subtitle="Direct HTML5 controller opens for public samples and one Xtream VOD candidate"
        onBack={onBack}
      />

      <div className="test-body">
        <div className="panel test-controls">
          <p className="hint">
            Run one sample at a time. This bypasses catalog playback logic, retries, and remux UI.
          </p>
          {tests.map((test) => (
            <button
              key={test.id}
              type="button"
              className="list-row focusable"
              data-focusable="true"
              onClick={() => runTest(test.label, test.url, { hls: test.hls })}
            >
              {test.label}
            </button>
          ))}
          <button
            type="button"
            className="list-row focusable"
            data-focusable="true"
            onClick={() => {
              try {
                controllerRef.current?.close();
                setActiveLabel('');
              } catch (_) {
                /* ignore */
              }
            }}
          >
            Stop playback
          </button>

          <div className="test-status">
            <div>{`Current: ${activeLabel || 'none'}`}</div>
            <div>{`Player: ${context.playerType || 'unknown'}`}</div>
            <div>{`URL kind: ${context.urlKind || 'unknown'}`}</div>
            {loadingVod ? <div>Loading Xtream sample…</div> : null}
            {xtreamError ? (
              <div className="test-error">{`Xtream sample error: ${xtreamError}`}</div>
            ) : null}
          </div>
        </div>

        <div className="panel test-log">
          <h2 className="section-title">Diagnostics Log</h2>
          <div className="test-url">{context.url || 'No URL opened yet'}</div>
          {latest.length ? (
            latest.map((entry, idx) => (
              <div key={`${entry.t}-${entry.event}-${idx}`} className="test-entry">
                {`${(entry.t / 1000).toFixed(1)}s ${entry.event} ct=${entry.currentTime ?? 'n/a'} dur=${entry.duration ?? 'n/a'} rs=${entry.readyState} ns=${entry.networkState} err=${entry.errorCode || 0}${entry.errorMessage ? ` ${entry.errorMessage}` : ''}${entry.detail ? ` ${entry.detail}` : ''}`}
              </div>
            ))
          ) : (
            <div className="hint">No playback events yet.</div>
          )}
        </div>
      </div>
    </div>
  );
}
