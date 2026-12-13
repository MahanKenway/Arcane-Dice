import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Music,
  Play,
  Pause,
  Upload,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Trash2,
} from 'lucide-react';
import { cn } from '../utils';
import { L, useAppLanguage } from '../i18n';

export interface Track {
  id: string;
  name: string;
  url: string;
}

export interface BardicAudioState {
  tracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  volume: number;
  playbackRate: number;
  isMuted: boolean;
  progress: number;
  duration: number;
  errorMessage: string | null;
  handlePlayPause: () => void;
  handleNext: () => void;
  handlePrev: () => void;
  handleSeek: (time: number) => void;
  handleLocalUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  selectTrack: (track: Track) => void;
  removeTrack: (id: string, e: React.MouseEvent) => void;
  setVolume: (v: number) => void;
  setPlaybackRate: (r: number) => void;
  toggleMute: () => void;
}

const STORAGE_KEY = 'bardic_custom_tracks';

function loadInitialTracks(): Track[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (t): t is Track =>
        Boolean(t && typeof t.id === 'string' && typeof t.name === 'string' && typeof t.url === 'string' && !t.url.startsWith('blob:'))
    );
    if (valid.length !== parsed.length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(valid));
    }
    return valid;
  } catch {
    return [];
  }
}

function persistNonBlobTracks(list: Track[]) {
  try {
    const persistable = list.filter((t) => !t.url.startsWith('blob:'));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persistable));
  } catch {
    // Ignore storage quota errors
  }
}

export function useBardicAudio(): BardicAudioState {
  const [tracks, setTracks] = useState<Track[]>(() => loadInitialTracks());
  const [currentTrack, setCurrentTrack] = useState<Track | null>(() => {
    const initial = loadInitialTracks();
    return initial.length > 0 ? initial[0] : null;
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolumeState] = useState(0.5);
  const [playbackRate, setPlaybackRateState] = useState(1.0);
  const [isMuted, setIsMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const tracksRef = useRef(tracks);
  const currentTrackRef = useRef(currentTrack);
  const isPlayingRef = useRef(isPlaying);
  const volumeRef = useRef(volume);
  const isMutedRef = useRef(isMuted);
  const playbackRateRef = useRef(playbackRate);
  const blobUrlsRef = useRef<Set<string>>(new Set());

  tracksRef.current = tracks;
  currentTrackRef.current = currentTrack;
  isPlayingRef.current = isPlaying;
  volumeRef.current = volume;
  isMutedRef.current = isMuted;
  playbackRateRef.current = playbackRate;

  const handleNext = useCallback(() => {
    const list = tracksRef.current;
    if (list.length <= 1) return;
    const current = currentTrackRef.current;
    const idx = current ? list.findIndex((t) => t.id === current.id) : -1;
    const nextIdx = idx === -1 ? 0 : (idx + 1) % list.length;
    setProgress(0);
    setErrorMessage(null);
    setCurrentTrack(list[nextIdx]);
    setIsPlaying(true);
  }, []);

  const handlePrev = useCallback(() => {
    const list = tracksRef.current;
    if (list.length <= 1) return;
    const current = currentTrackRef.current;
    const idx = current ? list.findIndex((t) => t.id === current.id) : -1;
    const prevIdx = idx <= 0 ? list.length - 1 : idx - 1;
    setProgress(0);
    setErrorMessage(null);
    setCurrentTrack(list[prevIdx]);
    setIsPlaying(true);
  }, []);

  // Sync Audio element with currentTrack without stale closures
  useEffect(() => {
    if (!currentTrack) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current.load();
      }
      setProgress(0);
      setDuration(0);
      setIsPlaying(false);
      return;
    }

    if (!audioRef.current) {
      audioRef.current = new Audio();
    }
    const audio = audioRef.current;
    audio.src = currentTrack.url;
    audio.volume = isMutedRef.current ? 0 : volumeRef.current;
    audio.playbackRate = playbackRateRef.current;
    setErrorMessage(null);

    const handleTimeUpdate = () => setProgress(audio.currentTime || 0);
    const handleDurationChange = () =>
      setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
    const handleEnded = () => {
      if (tracksRef.current.length <= 1) {
        setIsPlaying(false);
        setProgress(0);
      } else {
        handleNext();
      }
    };
    const handleAudioError = () => {
      setIsPlaying(false);
      setErrorMessage('Unable to play this audio file.');
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('durationchange', handleDurationChange);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleAudioError);

    if (isPlayingRef.current) {
      audio.play().catch(() => {
        setIsPlaying(false);
      });
    }

    return () => {
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('durationchange', handleDurationChange);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleAudioError);
    };
  }, [currentTrack, handleNext]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    if (!audioRef.current || !currentTrack) return;
    if (isPlaying) {
      audioRef.current.play().catch(() => {
        setIsPlaying(false);
      });
    } else {
      audioRef.current.pause();
    }
  }, [isPlaying, currentTrack]);

  // Clean up audio element & blob URLs on root unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current = null;
      }
      blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      blobUrlsRef.current.clear();
    };
  }, []);

  const handlePlayPause = useCallback(() => {
    if (!currentTrackRef.current) return;
    setErrorMessage(null);
    setIsPlaying((prev) => !prev);
  }, []);

  const handleSeek = useCallback((time: number) => {
    setProgress(time);
    if (audioRef.current && Number.isFinite(time)) {
      audioRef.current.currentTime = time;
    }
  }, []);

  const handleLocalUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const audioFiles = (Array.from(files) as File[]).filter(
      (file) => file.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac|m4a|aac|webm)$/i.test(file.name)
    );
    e.target.value = '';

    if (audioFiles.length === 0) {
      setErrorMessage('Please choose a valid audio file (MP3, WAV, OGG, FLAC, M4A).');
      return;
    }

    setErrorMessage(null);
    const newUploaded: Track[] = audioFiles.map((file) => {
      const url = URL.createObjectURL(file);
      blobUrlsRef.current.add(url);
      return {
        id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name: file.name.replace(/\.[^/.]+$/, ''),
        url,
      };
    });

    const updatedTracks = [...tracksRef.current, ...newUploaded];
    setTracks(updatedTracks);
    persistNonBlobTracks(updatedTracks);

    if (!currentTrackRef.current) {
      setCurrentTrack(newUploaded[0]);
    }
    setIsPlaying(true);
  }, []);

  const selectTrack = useCallback((track: Track) => {
    setErrorMessage(null);
    setProgress(0);
    setCurrentTrack(track);
    setIsPlaying(true);
  }, []);

  const removeTrack = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = tracksRef.current.find((t) => t.id === id);
    if (target && target.url.startsWith('blob:')) {
      URL.revokeObjectURL(target.url);
      blobUrlsRef.current.delete(target.url);
    }

    const updated = tracksRef.current.filter((t) => t.id !== id);
    setTracks(updated);
    persistNonBlobTracks(updated);

    if (currentTrackRef.current?.id === id) {
      setProgress(0);
      setDuration(0);
      if (updated.length > 0) {
        setCurrentTrack(updated[0]);
        setIsPlaying(true);
      } else {
        setCurrentTrack(null);
        setIsPlaying(false);
      }
    }
  }, []);

  const setVolume = useCallback((v: number) => {
    setVolumeState(v);
    setIsMuted(false);
  }, []);

  const setPlaybackRate = useCallback((r: number) => {
    setPlaybackRateState(r);
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  return {
    tracks,
    currentTrack,
    isPlaying,
    volume,
    playbackRate,
    isMuted,
    progress,
    duration,
    errorMessage,
    handlePlayPause,
    handleNext,
    handlePrev,
    handleSeek,
    handleLocalUpload,
    selectTrack,
    removeTrack,
    setVolume,
    setPlaybackRate,
    toggleMute,
  };
}

interface BardicSoundscapesProps {
  player?: BardicAudioState;
}

export default function BardicSoundscapes({ player: externalPlayer }: BardicSoundscapesProps) {
  const { lang, isFa } = useAppLanguage();
  const internalPlayer = useBardicAudio();
  const {
    tracks,
    currentTrack,
    isPlaying,
    volume,
    playbackRate,
    isMuted,
    progress,
    duration,
    errorMessage,
    handlePlayPause,
    handleNext,
    handlePrev,
    handleSeek,
    handleLocalUpload,
    selectTrack,
    removeTrack,
    setVolume,
    setPlaybackRate,
    toggleMute,
  } = externalPlayer ?? internalPlayer;

  const formatTime = (secs: number) => {
    if (isNaN(secs) || !isFinite(secs)) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="bg-black/35 backdrop-blur-md p-5 rounded-2xl border border-[#c9a461]/25 space-y-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 bg-[#c9a461]/12 rounded-xl border border-[#c9a461]/30 shrink-0">
            <Music className="w-4 h-4 text-[#dfc088]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-serif tracking-[0.18em] text-[#f3dfb6] uppercase font-semibold">
              {L(lang, 'Bardic Soundscapes', 'آهنگ و صدای محیط')}
            </h3>
            <p className="text-xs text-slate-400 italic truncate max-w-[180px] sm:max-w-[240px]">
              {currentTrack ? currentTrack.name : L(lang, 'No track selected', 'هنوز آهنگی نذاشتی')}
            </p>
          </div>
        </div>

        {/* Upload Button */}
        <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-black/45 hover:bg-black/65 border border-[#c9a461]/30 hover:border-[#dfc088]/70 text-xs text-[#f3dfb6] font-serif cursor-pointer transition-all whitespace-nowrap shrink-0">
          <Upload className="w-3.5 h-3.5 text-[#dfc088]" />
          <span>{L(lang, 'Upload Audio', 'آهنگ بذار')}</span>
          <input
            type="file"
            accept="audio/*"
            multiple
            onChange={handleLocalUpload}
            className="hidden"
          />
        </label>
      </div>

      {errorMessage && (
        <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg px-3 py-2">
          {errorMessage}
        </p>
      )}

      {/* Main Track Manager & Player */}
      <div className="space-y-3.5">
        {/* Playlist Codex */}
        <div className="bg-black/45 p-3 rounded-xl border border-white/10 flex flex-col min-h-[112px] max-h-[172px]">
          <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-[#c9a461]/15">
            <span className="text-[11px] text-[#dfc088]/80 font-serif uppercase tracking-[0.16em] font-semibold">
              {L(lang, 'Bardic Codex', 'لیست پخش')}
            </span>
            <span className="text-[11px] text-slate-400 font-mono">
              {L(lang, 'Session Ambiance', 'فضاسازی بازی')}
            </span>
          </div>

          {tracks.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-4">
              <p className="text-xs text-slate-400 font-serif italic">
                {L(lang, 'Codex is empty. Upload audio files to score your campaign.', 'فعلاً خالیه؛ یه فایل صوتی یا موسیقی متن اضافه کن تا حال‌وهوای بازی بسازه.')}
              </p>
            </div>
          ) : (
            <div className="space-y-1 overflow-y-auto pr-1 flex-1 hide-scrollbar">
              {tracks.map((track) => (
                <div
                  key={track.id}
                  onClick={() => selectTrack(track)}
                  className={cn(
                    'w-full py-2 px-3 rounded-xl text-xs font-serif transition-all duration-200 border flex items-center justify-between gap-2 group cursor-pointer',
                    isFa ? 'text-right' : 'text-left',
                    currentTrack?.id === track.id
                      ? 'bg-[#c9a461]/18 text-[#f6e2b7] border-[#dfc088]/55 font-semibold'
                      : 'text-slate-300 hover:text-white border-transparent hover:bg-white/5'
                  )}
                >
                  <span className="truncate pr-1">{track.name}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {currentTrack?.id === track.id && isPlaying && (
                      <Volume2 className="w-3.5 h-3.5 text-[#dfc088]" />
                    )}
                    <button
                      type="button"
                      onClick={(e) => removeTrack(track.id, e)}
                      className="opacity-70 sm:opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-300 rounded-md hover:bg-rose-500/15 transition-all duration-200 cursor-pointer"
                      title={L(lang, 'Remove track', 'حذف آهنگ')}
                      aria-label={L(lang, 'Remove track', 'حذف آهنگ')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Audio Controls Console */}
        <div className="bg-black/40 p-4 rounded-xl border border-white/10 space-y-3">
          {/* Progress Slider */}
          <div className="space-y-1.5">
            <div dir="ltr" className="flex justify-between items-center text-[11px] font-mono text-slate-400 tabular-nums">
              <span>{formatTime(progress)}</span>
              <span>{formatTime(duration)}</span>
            </div>
            <input
              type="range"
              min="0"
              max={duration > 0 ? duration : 100}
              value={Math.min(progress, duration > 0 ? duration : 100)}
              onChange={(e) => handleSeek(parseFloat(e.target.value))}
              disabled={!currentTrack || duration <= 0}
              aria-label="Audio playback progress"
              className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-[#dfc088] disabled:opacity-35"
            />
          </div>

          {/* Controls Bar */}
          <div className="flex items-center justify-between gap-3">
            <div dir="ltr" className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrev}
                disabled={tracks.length <= 1}
                className="p-2 rounded-xl bg-black/50 hover:bg-black/70 border border-[#c9a461]/20 hover:border-[#dfc088]/60 text-slate-300 hover:text-[#f6e2b7] transition-colors disabled:opacity-35 cursor-pointer"
                title={L(lang, 'Previous track', 'آهنگ قبلی')}
                aria-label={L(lang, 'Previous track', 'آهنگ قبلی')}
              >
                <SkipBack className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handlePlayPause}
                disabled={!currentTrack}
                className="p-2.5 rounded-full bg-gradient-to-b from-[#e8cb92] to-[#b58d46] hover:from-[#f6e2b7] hover:to-[#c9a461] text-[#110e1b] font-bold transition-all shadow-[0_0_16px_rgba(223,192,136,0.3)] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                title={isPlaying ? L(lang, 'Pause', 'توقف') : L(lang, 'Play', 'پخش')}
                aria-label={isPlaying ? L(lang, 'Pause', 'توقف') : L(lang, 'Play', 'پخش')}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-[#110e1b]" />
                ) : (
                  <Play className="w-4 h-4 fill-[#110e1b] ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={handleNext}
                disabled={tracks.length <= 1}
                className="p-2 rounded-xl bg-black/50 hover:bg-black/70 border border-[#c9a461]/20 hover:border-[#dfc088]/60 text-slate-300 hover:text-[#f6e2b7] transition-colors disabled:opacity-35 cursor-pointer"
                title={L(lang, 'Next track', 'آهنگ بعدی')}
                aria-label={L(lang, 'Next track', 'آهنگ بعدی')}
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            {/* Volume control */}
            <div dir="ltr" className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMute}
                className="p-1.5 rounded-lg bg-black/50 border border-[#c9a461]/20 text-slate-300 hover:text-[#f6e2b7] transition-colors cursor-pointer"
                title={isMuted ? L(lang, 'Unmute', 'وصل صدا') : L(lang, 'Mute', 'بی‌صدا')}
                aria-label={isMuted ? L(lang, 'Unmute', 'وصل صدا') : L(lang, 'Mute', 'بی‌صدا')}
              >
                {isMuted ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-300" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-[#dfc088]" />
                )}
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={volume}
                onChange={(e) => setVolume(parseFloat(e.target.value))}
                aria-label={L(lang, 'Audio volume', 'بلندی صدا')}
                className="w-20 h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-[#dfc088]"
              />
            </div>
          </div>

          {/* Playback speed selector */}
          <div className="flex items-center justify-between pt-2.5 border-t border-[#c9a461]/15 text-xs">
            <span className="font-serif uppercase tracking-wider text-slate-400">
              {L(lang, 'Tempo', 'سرعت پخش')}
            </span>
            <div dir="ltr" className="flex items-center gap-1.5">
              {[0.75, 1.0, 1.25, 1.5].map((rate) => (
                <button
                  type="button"
                  key={rate}
                  onClick={() => setPlaybackRate(rate)}
                  className={cn(
                    'px-2 py-1 rounded-lg border text-[11px] font-mono tabular-nums transition-all cursor-pointer',
                    playbackRate === rate
                      ? 'bg-[#c9a461]/20 border-[#dfc088]/65 text-[#f6e2b7] font-semibold'
                      : 'border-white/10 hover:border-[#c9a461]/40 text-slate-400 hover:text-slate-200'
                  )}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
