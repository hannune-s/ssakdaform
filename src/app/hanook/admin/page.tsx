"use client";

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  Camera,
  Trash2,
  Edit3,
  Plus,
  Check,
  ExternalLink,
  ArrowLeft,
  Sparkles,
  Settings,
  Lock,
  Image as ImageIcon,
  Calendar,
  Save,
  X,
  BarChart3,
  BookOpen,
  RefreshCw,
  QrCode,
  KeyRound,
  Eye,
  EyeOff,
  ShieldCheck,
  Copy,
  Link2
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getActiveStoreId, getLoggedInStore } from '@/lib/storeSession';
import { verifyPassword, hashPassword } from '@/lib/passwordCrypto';
import type { VisitLogData } from '@/lib/visitTracker';
import {
  DEFAULT_HANOOK_CONFIG,
  HanookConfig,
  HanookPost
} from '../page';

// 암호화된 해시값으로만 비교 (j00337)
const HANOOK_ADMIN_HASH =
  'cfda75eaf6e085d316a9d803906d7f0d529e6b8f44e2d18fb95a7623e12ff6b0';

// 휴대폰 고화질 사진을 선명도는 그대로 유지하면서 용량만 ~80-140KB(WebP)로 줄이는 함수
async function compressImageForSupabase(file: File): Promise<{
  dataUrl: string;
  originalKB: number;
  compressedKB: number;
  width: number;
  height: number;
}> {
  const originalKB = Math.round(file.size / 1024);

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('이미지 로드에 실패했습니다.'));
      img.onload = () => {
        // 스마트폰 레티나 화면에서도 선명한 최적 해상도 (최대 1080px)
        const MAX_SIDE = 1080;
        let targetW = img.width;
        let targetH = img.height;

        if (targetW > MAX_SIDE || targetH > MAX_SIDE) {
          if (targetW >= targetH) {
            targetH = Math.round((targetH * MAX_SIDE) / targetW);
            targetW = MAX_SIDE;
          } else {
            targetW = Math.round((targetW * MAX_SIDE) / targetH);
            targetH = MAX_SIDE;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('캔버스를 초기화하지 못했습니다.'));
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, targetW, targetH);

        // 1차: WebP 고화질(0.84) 시도
        let dataUrl = canvas.toDataURL('image/webp', 0.84);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        }

        // 만약 사진 디테일이 매우 복잡해서 170KB를 넘으면 0.76으로 한 번 더 깔끔하게 다이어트
        let compressedKB = Math.round((dataUrl.length * 3) / 4 / 1024);
        if (compressedKB > 170) {
          dataUrl = canvas.toDataURL('image/webp', 0.76);
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.76);
          }
          compressedKB = Math.round((dataUrl.length * 3) / 4 / 1024);
        }

        resolve({
          dataUrl,
          originalKB,
          compressedKB,
          width: targetW,
          height: targetH
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const TAG_OPTIONS = [
  '오늘의 이야기',
  '작업실 노트',
  '오늘의 한우·작품',
  '단골 식구들께',
  '소소한 일상'
];

export default function HanookAdminPage() {
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  const [posts, setPosts] = useState<HanookPost[]>([]);
  const [config, setConfig] = useState<HanookConfig>(DEFAULT_HANOOK_CONFIG);
  const [configRowId, setConfigRowId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // 글 작성 / 수정 폼 상태
  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [dateLabel, setDateLabel] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageStats, setImageStats] = useState<{
    originalKB: number;
    compressedKB: number;
    width: number;
    height: number;
  } | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 관리자 비밀번호 상태 (Supabase __hanook_admin_auth__ 에 SHA-256 해시로 저장)
  const [authRowId, setAuthRowId] = useState<string | number | null>(null);
  const [customPinHash, setCustomPinHash] = useState<string | null>(null);
  const [pinUpdatedAt, setPinUpdatedAt] = useState<string | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [isUnlocking, setIsUnlocking] = useState(false);

  // 비밀번호 변경 폼 상태
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [showPinText, setShowPinText] = useState(false);
  const [pinChangeError, setPinChangeError] = useState('');
  const [pinChangeSuccess, setPinChangeSuccess] = useState('');
  const [isSavingPin, setIsSavingPin] = useState(false);

  // 상단/좌측 메뉴 탭: 'posts' (이야기 관리) | 'stats' (접속 통계) | 'config' (소개글 설정) | 'password' (비밀번호 변경)
  const [activeMenu, setActiveMenu] = useState<'posts' | 'stats' | 'config' | 'password'>('posts');
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configSaved, setConfigSaved] = useState(false);

  // 방문자 접속 통계 상태
  const [visitLogs, setVisitLogs] = useState<Array<{ id: string; submitted_at: string; data: VisitLogData }>>([]);
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const [statsPeriod, setStatsPeriod] = useState<'today' | '7days' | 'all'>('today');
  const [statsPageFilter, setStatsPageFilter] = useState<'all' | 'store_qr' | 'blog'>('all');
  const [excludeAdminVisits, setExcludeAdminVisits] = useState(true);
  const [trackingLinkTarget, setTrackingLinkTarget] = useState<'store' | 'blog'>('store');
  const [copiedSourceTag, setCopiedSourceTag] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // 이미 j00337 사장님으로 로그인되어 있거나 이전에 인증했으면 바로 열림
    try {
      const activeId = getActiveStoreId();
      const loggedIn = getLoggedInStore();
      const savedUnlock = sessionStorage.getItem('hanook_admin_unlocked');
      if (
        activeId === 'j00337' ||
        loggedIn?.store_id === 'j00337' ||
        savedUnlock === 'true'
      ) {
        setIsUnlocked(true);
      }
      // 어드민에 접속한 기기는 관리자 기기로 표시해 통계에서 구분 가능하도록 저장
      localStorage.setItem('hanook_exclude_my_device', '1');
      if (new URLSearchParams(window.location.search).get('tab') === 'stats') {
        setActiveMenu('stats');
      }
    } catch {}

    loadData();
    loadVisitStats();
  }, []);

  async function loadVisitStats() {
    setIsLoadingStats(true);
    try {
      const { data: rows } = await supabase
        .from('ssakdaform_responses')
        .select('id, submitted_at, data')
        .eq('store_id', '__hq__')
        .eq('form_id', '__visit_log__')
        .order('submitted_at', { ascending: false })
        .limit(500);

      const jRows = (rows || [])
        .filter((r: any) => r?.data?.targetStoreId === 'j00337')
        .map((r: any) => ({
          id: String(r.id),
          submitted_at: r.submitted_at || r.data?.visitedAt || new Date().toISOString(),
          data: r.data as VisitLogData,
        }));

      setVisitLogs(jRows);
    } catch (err) {
      console.error('Failed to load visit stats:', err);
    } finally {
      setIsLoadingStats(false);
    }
  }

  async function loadData() {
    setIsLoading(true);
    try {
      const { data: rows } = await supabase
        .from('ssakdaform_responses')
        .select('*')
        .eq('store_id', 'hanook')
        .order('submitted_at', { ascending: false });

      if (rows && rows.length > 0) {
        const authRow = rows.find((r: any) => r.form_id === '__hanook_admin_auth__');
        if (authRow?.data?.pinHash) {
          setAuthRowId(authRow.id);
          setCustomPinHash(String(authRow.data.pinHash));
          setPinUpdatedAt(authRow.data.updatedAt || authRow.submitted_at || null);
        }

        const cfgRow = rows.find((r: any) => r.form_id === '__hanook_config__');
        if (cfgRow) {
          setConfigRowId(cfgRow.id);
          if (cfgRow.data) {
            setConfig({ ...DEFAULT_HANOOK_CONFIG, ...cfgRow.data });
          }
        }

        const postRows = rows
          .filter((r: any) => r.form_id === '__hanook_post__')
          .map((r: any) => ({
            id: r.id,
            created_at: r.submitted_at || r.created_at || new Date().toISOString(),
            title: r.data?.title || '',
            content: r.data?.content || '',
            imageUrl: r.data?.imageUrl || '',
            dateLabel: r.data?.dateLabel || '',
            tag: r.data?.tag || '오늘의 이야기',
            likes: Number(r.data?.likes || 0)
          }))
          .sort((a, b) => {
            const ta = new Date(a.created_at).getTime() || 0;
            const tb = new Date(b.created_at).getTime() || 0;
            return tb - ta;
          });

        setPosts(postRows);
      }
    } catch (err) {
      console.error('Load error:', err);
    } finally {
      setAuthLoaded(true);
      setIsLoading(false);
    }
  }

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    const trimmed = pinInput.trim();
    if (!trimmed) {
      setPinError('비밀번호를 입력해 주세요.');
      return;
    }

    setIsUnlocking(true);
    try {
      let targetHash = customPinHash || HANOOK_ADMIN_HASH;

      // 아직 DB 인증 정보가 로드되기 전 제출한 경우 즉시 최신 해시 조회
      if (!authLoaded) {
        const { data: authRows } = await supabase
          .from('ssakdaform_responses')
          .select('id, data, submitted_at')
          .eq('store_id', 'hanook')
          .eq('form_id', '__hanook_admin_auth__')
          .order('submitted_at', { ascending: false })
          .limit(1);

        const latest = authRows?.[0];
        if (latest?.data?.pinHash) {
          setAuthRowId(latest.id);
          setCustomPinHash(String(latest.data.pinHash));
          setPinUpdatedAt(latest.data.updatedAt || latest.submitted_at || null);
          targetHash = String(latest.data.pinHash);
        }
        setAuthLoaded(true);
      }

      const inputLowerHash = await hashPassword(trimmed.toLowerCase());

      if (inputLowerHash === targetHash) {
        sessionStorage.setItem('hanook_admin_unlocked', 'true');
        setPinInput('');
        setIsUnlocked(true);
      } else {
        setPinError('비밀번호가 일치하지 않습니다.');
      }
    } catch {
      setPinError('인증 확인 중 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinChangeError('');
    setPinChangeSuccess('');

    const cur = currentPinInput.trim();
    const nextPin = newPinInput.replace(/\D/g, '');
    const confirmPin = confirmPinInput.replace(/\D/g, '');

    if (!cur) {
      setPinChangeError('현재 비밀번호를 입력해 주세요.');
      return;
    }

    if (!/^\d{4}$/.test(nextPin)) {
      setPinChangeError('새 비밀번호는 숫자 4자리로 입력해 주세요.');
      return;
    }

    if (nextPin !== confirmPin) {
      setPinChangeError('새 비밀번호와 확인 번호가 일치하지 않습니다.');
      return;
    }

    setIsSavingPin(true);
    try {
      const activeHash = customPinHash || HANOOK_ADMIN_HASH;
      const curHash = await hashPassword(cur.toLowerCase());
      if (curHash !== activeHash) {
        setPinChangeError('현재 비밀번호가 일치하지 않습니다.');
        return;
      }

      const newHash = await hashPassword(nextPin);
      const updatedAt = new Date().toISOString();
      const authPayload = {
        pinHash: newHash,
        isFourDigitPin: true,
        updatedAt
      };

      if (authRowId) {
        const { error } = await supabase
          .from('ssakdaform_responses')
          .update({ data: authPayload })
          .eq('id', authRowId);
        if (error) throw error;
      } else {
        const { data: inserted, error } = await supabase
          .from('ssakdaform_responses')
          .insert([
            {
              store_id: 'hanook',
              form_id: '__hanook_admin_auth__',
              status: '보안설정',
              data: authPayload
            }
          ])
          .select('*')
          .maybeSingle();
        if (error) throw error;
        if (inserted) setAuthRowId(inserted.id);
      }

      setCustomPinHash(newHash);
      setPinUpdatedAt(updatedAt);
      setCurrentPinInput('');
      setNewPinInput('');
      setConfirmPinInput('');
      setPinChangeSuccess('숫자 4자리 비밀번호로 안전하게 변경되었습니다!');
    } catch (err: any) {
      setPinChangeError('비밀번호 저장 실패: ' + (err.message || '오류가 발생했습니다.'));
    } finally {
      setIsSavingPin(false);
    }
  };

  const handleLockNow = () => {
    try {
      sessionStorage.removeItem('hanook_admin_unlocked');
    } catch {}
    setPinInput('');
    setPinError('');
    setIsUnlocked(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressing(true);
    try {
      const result = await compressImageForSupabase(file);
      setImageUrl(result.dataUrl);
      setImageStats({
        originalKB: result.originalKB,
        compressedKB: result.compressedKB,
        width: result.width,
        height: result.height
      });
    } catch (err: any) {
      alert(err.message || '사진 처리 중 오류가 발생했습니다.');
    } finally {
      setIsCompressing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const resetForm = () => {
    setEditingPostId(null);
    setTitle('');
    setContent('');
    setDateLabel('');
    setImageUrl('');
    setImageStats(null);
  };

  const handleEditClick = (post: HanookPost) => {
    setEditingPostId(post.id);
    setTitle(post.title || '');
    setContent(post.content || '');
    setDateLabel(post.dateLabel || '');
    setImageUrl(post.imageUrl || '');
    setImageStats(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSavePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() && !title.trim() && !imageUrl) {
      alert('사진이나 오늘의 이야기 내용을 입력해 주세요.');
      return;
    }

    setIsSubmitting(true);
    try {
      const postPayload = {
        title: title.trim(),
        content: content.trim(),
        dateLabel: dateLabel.trim(),
        imageUrl
      };

      if (editingPostId) {
        const { error } = await supabase
          .from('ssakdaform_responses')
          .update({ data: postPayload })
          .eq('id', editingPostId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('ssakdaform_responses')
          .insert([
            {
              store_id: 'hanook',
              form_id: '__hanook_post__',
              status: '게시중',
              data: postPayload
            }
          ]);
        if (error) throw error;
      }

      resetForm();
      await loadData();
      alert(editingPostId ? '이야기가 수정되었습니다!' : '새로운 이야기가 등록되었습니다!');
    } catch (err: any) {
      alert('저장 실패: ' + (err.message || '오류가 발생했습니다.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeletePost = async (postId: number) => {
    if (!confirm('이 이야기를 삭제하시겠습니까?')) return;
    try {
      const { error } = await supabase
        .from('ssakdaform_responses')
        .delete()
        .eq('id', postId);
      if (error) throw error;
      if (editingPostId === postId) resetForm();
      setPosts(prev => prev.filter(p => p.id !== postId));
    } catch (err: any) {
      alert('삭제 실패: ' + (err.message || '오류가 발생했습니다.'));
    }
  };

  const handleSaveConfig = async () => {
    setIsSavingConfig(true);
    setConfigSaved(false);
    try {
      if (configRowId) {
        const { error } = await supabase
          .from('ssakdaform_responses')
          .update({ data: config })
          .eq('id', configRowId);
        if (error) throw error;
      } else {
        const { data: inserted, error } = await supabase
          .from('ssakdaform_responses')
          .insert([
            {
              store_id: 'hanook',
              form_id: '__hanook_config__',
              status: '설정',
              data: config
            }
          ])
          .select('*')
          .maybeSingle();
        if (error) throw error;
        if (inserted) setConfigRowId(inserted.id);
      }
      setConfigSaved(true);
      setTimeout(() => setConfigSaved(false), 2000);
    } catch (err: any) {
      alert('설정 저장 실패: ' + (err.message || '오류'));
    } finally {
      setIsSavingConfig(false);
    }
  };

  const formatDate = (isoStr: string, customLabel?: string) => {
    if (customLabel) return customLabel;
    try {
      const d = new Date(isoStr);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}. ${m}. ${day}`;
    } catch {
      return '';
    }
  };

  if (!isUnlocked) {
    const isFourDigitMode = Boolean(customPinHash);
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-4">
        <div className="bg-white w-full max-w-sm rounded-3xl p-7 shadow-xl border border-[#EAE2D6]">
          <div className="w-12 h-12 rounded-2xl bg-purple-100 text-[#5B21B6] flex items-center justify-center mx-auto mb-4">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-black text-center text-[#2C221E]">
            HANOOK 미니블로그 관리
          </h1>
          <p className="text-xs text-center text-[#8C7A6B] mt-1 mb-6 leading-relaxed">
            사장님 전용 관리 페이지입니다.
            <br />
            {isFourDigitMode
              ? '설정하신 숫자 4자리 비밀번호를 입력해 주세요.'
              : '매장 어드민 비밀번호를 입력해 주세요.'}
          </p>

          <form onSubmit={handleUnlock} className="space-y-3">
            <input
              type="password"
              inputMode={isFourDigitMode ? 'numeric' : 'text'}
              pattern={isFourDigitMode ? '[0-9]*' : undefined}
              maxLength={isFourDigitMode ? 4 : 32}
              value={pinInput}
              onChange={e => {
                const v = e.target.value;
                setPinInput(isFourDigitMode ? v.replace(/\D/g, '').slice(0, 4) : v);
              }}
              placeholder={isFourDigitMode ? '숫자 4자리 비밀번호' : '매장 비밀번호 입력'}
              className={`w-full px-4 py-3 rounded-xl border border-gray-300 focus:outline-none focus:border-[#5B21B6] focus:ring-2 focus:ring-purple-200 font-bold text-center ${
                isFourDigitMode ? 'text-lg tracking-[0.45em] placeholder:tracking-normal placeholder:text-sm' : 'text-sm'
              }`}
              autoFocus
            />
            {pinError && (
              <p className="text-xs text-red-600 font-bold text-center">{pinError}</p>
            )}
            <button
              type="submit"
              disabled={isUnlocking}
              className="w-full py-3 rounded-xl bg-[#3B0764] hover:bg-[#5B21B6] disabled:opacity-60 text-white font-extrabold text-sm transition-colors shadow-sm"
            >
              {isUnlocking ? '확인 중...' : '관리 페이지 입장하기'}
            </button>
          </form>

          <div className="mt-4 text-center">
            <Link
              href="/hanook"
              className="text-xs font-bold text-[#8C7A6B] hover:text-[#5B21B6] underline"
            >
              고객용 미니블로그 보러가기 &rarr;
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // 접속 통계 필터 계산
  const filteredVisits = visitLogs.filter((row) => {
    const d = row.data;
    if (!d) return false;
    if (excludeAdminVisits && d.isAdmin) return false;
    if (statsPageFilter === 'store_qr' && d.pageType === 'blog') return false;
    if (statsPageFilter === 'blog' && d.pageType !== 'blog') return false;

    const visitDate = new Date(row.submitted_at);
    const now = new Date();
    if (statsPeriod === 'today') {
      return (
        visitDate.getFullYear() === now.getFullYear() &&
        visitDate.getMonth() === now.getMonth() &&
        visitDate.getDate() === now.getDate()
      );
    }
    if (statsPeriod === '7days') {
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(now.getDate() - 6);
      sevenDaysAgo.setHours(0, 0, 0, 0);
      return visitDate >= sevenDaysAgo;
    }
    return true;
  });

  const totalVisitCount = filteredVisits.length;
  const uniqueVisitorCount = new Set(
    filteredVisits.map((v) => v.data?.visitorId || v.id)
  ).size;
  const storeQrVisits = filteredVisits.filter((v) => v.data?.pageType !== 'blog').length;
  const blogVisits = filteredVisits.filter((v) => v.data?.pageType === 'blog').length;
  const pcCount = filteredVisits.filter((v) => v.data?.channel === 'PC Web').length;
  const mobileCount = filteredVisits.filter((v) => v.data?.channel === 'Mobile Web').length;
  const appCount = filteredVisits.filter((v) => v.data?.channel === 'App').length;
  const pct = (n: number) => (totalVisitCount > 0 ? Math.round((n / totalVisitCount) * 100) : 0);

  const periodLabel =
    statsPeriod === 'today' ? '오늘' : statsPeriod === '7days' ? '최근 7일' : '전체';

  const resolveDisplaySource = (d?: VisitLogData): string => {
    if (!d) return '직접 접속 (QR·주소)';
    const raw = String(d.referrer || '').trim();
    if (!raw || raw === 'QR / 직접접속') {
      if (d.channel === 'App') return '홈화면 앱 실행';
      if (Number(d.visitCount || 1) > 1) return '저장창 / 직접 재방문';
      return '직접 접속 (QR·주소)';
    }
    return raw;
  };

  const getSourceBadgeClass = (sourceLabel: string): string => {
    if (sourceLabel.includes('당근')) return 'bg-orange-50 text-orange-700 border-orange-200';
    if (sourceLabel.includes('현장 QR')) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (sourceLabel.includes('푸시')) return 'bg-rose-50 text-rose-700 border-rose-200';
    if (sourceLabel.includes('네이버') || sourceLabel.includes('블로그'))
      return 'bg-green-50 text-green-700 border-green-200';
    if (sourceLabel.includes('카톡') || sourceLabel.includes('카카오'))
      return 'bg-amber-50 text-amber-800 border-amber-200';
    if (sourceLabel.includes('인스타')) return 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200';
    if (sourceLabel.includes('홈화면 앱')) return 'bg-sky-50 text-sky-700 border-sky-200';
    if (sourceLabel.includes('재방문')) return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    if (sourceLabel.includes('내부 이동')) return 'bg-gray-100 text-gray-600 border-gray-200';
    return 'bg-slate-50 text-slate-700 border-slate-200';
  };

  const sourceCounts = Object.entries(
    filteredVisits.reduce<Record<string, number>>((acc, row) => {
      const label = resolveDisplaySource(row.data);
      acc[label] = (acc[label] || 0) + 1;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1]);

  const TRACKING_CHANNELS = [
    { tag: 'daangn', name: '당근마켓 프로필용', badge: '당근마켓' },
    { tag: 'naver', name: '네이버 플레이스·블로그용', badge: '네이버' },
    { tag: 'insta', name: '인스타그램 프로필용', badge: '인스타그램' },
    { tag: 'kakao', name: '카톡 · 문자 안내용', badge: '카톡 / 문자' },
    { tag: 'qr', name: '매장 현장 QR코드용', badge: '매장 현장 QR' }
  ];

  const handleCopyTrackingUrl = (tag: string) => {
    const prodOrigin =
      typeof window !== 'undefined' && !window.location.hostname.includes('localhost')
        ? window.location.origin
        : 'https://ssakdaform-9cqv.vercel.app';
    const basePath = trackingLinkTarget === 'store' ? '/store/j00337' : '/hanook';
    const fullUrl = `${prodOrigin}${basePath}?src=${tag}`;
    navigator.clipboard.writeText(fullUrl).then(() => {
      setCopiedSourceTag(tag);
      setTimeout(() => setCopiedSourceTag(prev => (prev === tag ? null : prev)), 2000);
    });
  };

  const formatVisitDateTime = (isoStr: string) => {
    try {
      const d = new Date(isoStr);
      return d.toLocaleString('ko-KR', {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      });
    } catch {
      return isoStr;
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#2C221E] flex flex-col md:flex-row">
      {/* 좌측 고정 사이드바 메뉴 (PC: 왼쪽 고정 / 모바일: 상단 가로 메뉴바 - 햄버거 없음) */}
      <aside className="w-full md:w-[235px] bg-white border-b md:border-b-0 md:border-r border-gray-200 shrink-0 md:min-h-screen md:sticky md:top-0 md:h-screen flex flex-col">
        {/* 브랜드 타이틀 */}
        <div className="px-5 py-4 md:py-5 flex items-center justify-between md:justify-start gap-2.5 border-b md:border-b-0 border-gray-100">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#059669]/10 text-[#059669] flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <span className="text-[16px] font-black text-[#047857] tracking-tight">
              HANOOK Admin
            </span>
          </div>
          <Link
            href="/hanook"
            target="_blank"
            className="md:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#059669] text-white text-[11px] font-extrabold"
          >
            <ExternalLink className="w-3 h-3" />
            <span>블로그 보기</span>
          </Link>
        </div>

        {/* PC 상단 바로가기 버튼 (두번째 참고 이미지의 초록 바로가기 버튼 스타일) */}
        <div className="hidden md:block px-4 pb-4 space-y-2">
          <Link
            href="/hanook"
            target="_blank"
            className="w-full py-2.5 px-3 rounded-xl bg-[#00C73C] hover:bg-[#00B035] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>꽃육점 블로그 바로가기</span>
          </Link>
          <Link
            href="/store/j00337"
            target="_blank"
            className="w-full py-2 px-3 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#4C1D95] border border-purple-200 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>매장 QR 싹다폼 열기</span>
          </Link>
        </div>

        {/* 메뉴 리스트 (PC 세로 / 모바일 가로 나열) */}
        <nav className="px-3 py-2 md:py-1 flex flex-row md:flex-col gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveMenu('posts')}
            className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-[13px] font-extrabold transition-colors whitespace-nowrap shrink-0 ${
              activeMenu === 'posts'
                ? 'bg-[#E6F9EC] text-[#059669]'
                : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>이야기 관리</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveMenu('stats');
              loadVisitStats();
            }}
            className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-[13px] font-extrabold transition-colors whitespace-nowrap shrink-0 ${
              activeMenu === 'stats'
                ? 'bg-[#E6F9EC] text-[#059669]'
                : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
            }`}
          >
            <BarChart3 className="w-4 h-4 shrink-0" />
            <span>접속 통계</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveMenu('config')}
            className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-[13px] font-extrabold transition-colors whitespace-nowrap shrink-0 ${
              activeMenu === 'config'
                ? 'bg-[#E6F9EC] text-[#059669]'
                : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>소개글 설정</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveMenu('password');
              setPinChangeError('');
              setPinChangeSuccess('');
            }}
            className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-[13px] font-extrabold transition-colors whitespace-nowrap shrink-0 ${
              activeMenu === 'password'
                ? 'bg-[#E6F9EC] text-[#059669]'
                : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
            }`}
          >
            <KeyRound className="w-4 h-4 shrink-0" />
            <span>비밀번호 변경</span>
          </button>
        </nav>

        <div className="hidden md:flex flex-col gap-2 mt-auto p-4 border-t border-gray-100">
          <button
            type="button"
            onClick={handleLockNow}
            className="w-full py-2 px-3 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-600 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>어드민 화면 잠그기</span>
          </button>
          <span className="text-[11px] text-gray-400 font-medium text-center">
            꽃육점-HANOOK 통합 관리자
          </span>
        </div>
      </aside>

      {/* 우측 메인 콘텐츠 영역 */}
      <main className="flex-1 min-w-0 px-4 sm:px-8 py-6 sm:py-8 pb-20">
        {/* === 메뉴 1: 📊 방문자 접속 통계 === */}
        {activeMenu === 'stats' && (
          <div className="max-w-5xl mx-auto space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h1 className="text-2xl font-black text-gray-900 tracking-tight">
                  방문자 접속 통계
                </h1>
                <p className="text-xs sm:text-sm text-gray-500 mt-1 font-medium">
                  매장 유리창 QR · 싹다폼(<code>/store/j00337</code>)과 꽃육점 미니블로그(<code>/hanook</code>) 실시간 접속 현황입니다.
                </p>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-700 bg-white px-3 py-2 rounded-xl border border-gray-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={excludeAdminVisits}
                    onChange={(e) => setExcludeAdminVisits(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-[#00C73C]"
                  />
                  <span>내 기기(관리자) 방문 제외</span>
                </label>

                <button
                  type="button"
                  onClick={loadVisitStats}
                  disabled={isLoadingStats}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-gray-50 border border-gray-200 text-xs font-extrabold text-gray-700 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStats ? 'animate-spin' : ''}`} />
                  <span>새로고침</span>
                </button>
              </div>
            </div>

            {/* 기간 & 페이지 필터 버튼 (두번째 이미지 스타일) */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {(
                  [
                    { key: 'today', label: '오늘' },
                    { key: '7days', label: '최근 7일' },
                    { key: 'all', label: '전체' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatsPeriod(tab.key)}
                    className={`px-4 py-1.5 rounded-full text-xs sm:text-[13px] font-extrabold transition-all ${
                      statsPeriod === tab.key
                        ? 'bg-[#00C73C] text-white shadow-xs'
                        : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                {(
                  [
                    { key: 'all', label: '전체 링크' },
                    { key: 'store_qr', label: '매장 QR · 싹다폼' },
                    { key: 'blog', label: '미니블로그' },
                  ] as const
                ).map((pTab) => (
                  <button
                    key={pTab.key}
                    type="button"
                    onClick={() => setStatsPageFilter(pTab.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors border ${
                      statsPageFilter === pTab.key
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {pTab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 상단 요약 카드 3개 (좌측 컬러 바 디자인) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* 카드 1: 총 방문자 */}
              <div className="bg-white rounded-2xl p-5 shadow-xs border border-gray-100 border-l-4 border-l-[#00C73C]">
                <p className="text-xs font-bold text-gray-500">
                  {periodLabel} 총 접속 수 (순방문자 {uniqueVisitorCount}명)
                </p>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-4xl font-black text-[#00A832] tracking-tight">
                    {totalVisitCount}
                  </span>
                  <span className="text-sm font-bold text-gray-600">회</span>
                </div>
              </div>

              {/* 카드 2: QR·싹다폼 vs 블로그 */}
              <div className="bg-white rounded-2xl p-5 shadow-xs border border-gray-100 border-l-4 border-l-amber-400">
                <p className="text-xs font-bold text-gray-500">
                  방문 페이지 구분 ({periodLabel})
                </p>
                <div className="mt-3 space-y-1.5 text-xs font-bold">
                  <div className="flex items-center justify-between">
                    <span className="text-gray-700">매장 QR · 싹다폼</span>
                    <span className="text-amber-600 font-extrabold text-sm">
                      {storeQrVisits}회 ({pct(storeQrVisits)}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-700">꽃육점 미니블로그</span>
                    <span className="text-[#5B21B6] font-extrabold text-sm">
                      {blogVisits}회 ({pct(blogVisits)}%)
                    </span>
                  </div>
                </div>
              </div>

              {/* 카드 3: 유입 경로 */}
              <div className="bg-white rounded-2xl p-5 shadow-xs border border-gray-100 border-l-4 border-l-emerald-500">
                <p className="text-xs font-bold text-gray-500">
                  유입 경로 ({periodLabel})
                </p>
                <div className="mt-2.5 space-y-1 text-xs font-bold">
                  <div className="flex items-center justify-between">
                    <span className="text-gray-700">Mobile Web</span>
                    <span className="text-[#059669] font-extrabold">
                      {mobileCount}회 ({pct(mobileCount)}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-700">App (홈화면 추가)</span>
                    <span className="text-sky-600 font-extrabold">
                      {appCount}회 ({pct(appCount)}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-700">PC Web</span>
                    <span className="text-gray-700 font-extrabold">
                      {pcCount}회 ({pct(pcCount)}%)
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 유입 출처별 실시간 집계 + 채널별 구분 링크 원클릭 복사 */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* 좌측: 유입 출처별 건수 요약 */}
              <div className="lg:col-span-5 bg-white rounded-2xl p-5 shadow-xs border border-gray-200/80">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-[13.5px] font-black text-gray-900">
                    유입 출처별 집계 ({periodLabel})
                  </h3>
                  <span className="text-[11px] font-semibold text-gray-400">
                    어디서 들어왔는지 구분
                  </span>
                </div>
                {sourceCounts.length === 0 ? (
                  <p className="text-xs text-gray-400 py-4 text-center">
                    집계된 방문 기록이 없습니다.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {sourceCounts.map(([srcName, cnt]) => (
                      <div
                        key={srcName}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg border font-extrabold ${getSourceBadgeClass(
                            srcName
                          )}`}
                        >
                          {srcName}
                        </span>
                        <span className="font-black text-gray-800">
                          {cnt}회 <span className="text-gray-400 font-semibold">({pct(cnt)}%)</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 우측: 당근·네이버·인스타·QR 유입 구분용 링크 복사 */}
              <div className="lg:col-span-7 bg-white rounded-2xl p-5 shadow-xs border border-gray-200/80">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <h3 className="text-[13.5px] font-black text-gray-900 flex items-center gap-1.5">
                    <Link2 className="w-4 h-4 text-[#059669]" />
                    <span>채널별 유입 구분용 링크 복사</span>
                  </h3>
                  <div className="inline-flex p-0.5 rounded-lg bg-gray-100 border border-gray-200 text-[11px] font-extrabold">
                    <button
                      type="button"
                      onClick={() => setTrackingLinkTarget('store')}
                      className={`px-2.5 py-1 rounded-md transition-colors ${
                        trackingLinkTarget === 'store'
                          ? 'bg-white text-gray-900 shadow-2xs'
                          : 'text-gray-500 hover:text-gray-800'
                      }`}
                    >
                      매장 싹다폼 (/store/j00337)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrackingLinkTarget('blog')}
                      className={`px-2.5 py-1 rounded-md transition-colors ${
                        trackingLinkTarget === 'blog'
                          ? 'bg-white text-gray-900 shadow-2xs'
                          : 'text-gray-500 hover:text-gray-800'
                      }`}
                    >
                      블로그 (/hanook)
                    </button>
                  </div>
                </div>
                <p className="text-[11.5px] text-gray-500 font-medium mb-3 leading-relaxed">
                  당근마켓·네이버·인스타 프로필에 아래 전용 링크를 복사해 걸어두시면 누가 어디를 보고 들어왔는지 정확히 찍힙니다. (싹다폼 어드민의 QR 다운로드 및 푸시 알림은 자동 적용됨)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {TRACKING_CHANNELS.map((ch) => {
                    const isCopied = copiedSourceTag === ch.tag;
                    return (
                      <button
                        key={ch.tag}
                        type="button"
                        onClick={() => handleCopyTrackingUrl(ch.tag)}
                        className={`px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-all active:scale-[0.99] ${
                          isCopied
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                            : 'bg-gray-50/70 hover:bg-gray-100/80 border-gray-200 text-gray-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[12px] font-extrabold truncate">{ch.name}</div>
                          <div className="text-[10.5px] text-gray-400 font-mono truncate">
                            {trackingLinkTarget === 'store' ? '/store/j00337' : '/hanook'}?src={ch.tag}
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-extrabold shrink-0 ${
                            isCopied
                              ? 'bg-emerald-600 text-white'
                              : 'bg-white border border-gray-200 text-gray-700'
                          }`}
                        >
                          {isCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{isCopied ? '복사됨' : '복사'}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 최근 접속 기록 테이블 */}
            <div className="bg-white rounded-2xl shadow-xs border border-gray-200/80 overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                <h2 className="text-[15px] font-black text-gray-900">
                  최근 접속 기록 ({periodLabel} · 최근 {Math.min(filteredVisits.length, 30)}건)
                </h2>
                <span className="text-[11px] text-gray-400 font-semibold">
                  실시간 자동 집계
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[620px]">
                  <thead className="bg-gray-50/80 border-b border-gray-100">
                    <tr className="text-[12px] font-bold text-gray-500">
                      <th className="px-5 py-3">접속 시간</th>
                      <th className="px-4 py-3">유입 기기</th>
                      <th className="px-4 py-3">유입 출처</th>
                      <th className="px-4 py-3">방문 구분</th>
                      <th className="px-5 py-3">접속 상세경로</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 text-[13px]">
                    {isLoadingStats ? (
                      <tr>
                        <td colSpan={5} className="px-5 py-10 text-center text-gray-400 text-xs font-medium">
                          접속 통계를 불러오는 중입니다...
                        </td>
                      </tr>
                    ) : filteredVisits.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-5 py-12 text-center text-gray-400 text-xs font-medium">
                          아직 기록된 고객 접속 내역이 없습니다.
                          <br />
                          <span className="text-[11px] text-gray-400 mt-1 inline-block">
                            손님이 매장 유리창 QR이나 싹다폼·블로그 링크로 접속하면 이곳에 실시간으로 기록됩니다.
                          </span>
                        </td>
                      </tr>
                    ) : (
                      filteredVisits.slice(0, 30).map((row) => {
                        const d = row.data;
                        const vc = Number(d.visitCount || 1);
                        const isRevisit = vc > 1;
                        return (
                          <tr key={row.id} className="hover:bg-gray-50/70 transition-colors">
                            <td className="px-5 py-3.5 text-gray-600 font-medium whitespace-nowrap">
                              {formatVisitDateTime(row.submitted_at)}
                            </td>
                            <td className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                              <span
                                className={
                                  d.channel === 'App'
                                    ? 'text-sky-600'
                                    : d.channel === 'Mobile Web'
                                      ? 'text-gray-900'
                                      : 'text-gray-700'
                                }
                              >
                                {d.channel || 'Mobile Web'}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              {(() => {
                                const srcLabel = resolveDisplaySource(d);
                                return (
                                  <span
                                    className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11.5px] font-extrabold ${getSourceBadgeClass(
                                      srcLabel
                                    )}`}
                                  >
                                    {srcLabel}
                                  </span>
                                );
                              })()}
                              {d.isAdmin && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 text-[10px] font-bold">
                                  관리자
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              {isRevisit ? (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">
                                  재방문 ({vc}회)
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200/70 text-[11px] font-extrabold">
                                  첫 방문
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-gray-500 font-mono text-xs whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-sans font-bold ${
                                    d.pageType === 'blog'
                                      ? 'bg-purple-50 text-[#5B21B6]'
                                      : 'bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  {d.pageType === 'blog' ? '블로그' : '매장QR'}
                                </span>
                                <span>{d.path || '/store/j00337'}</span>
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* === 메뉴 2: ⚙️ 소개글 설정 === */}
        {activeMenu === 'config' && (
          <div className="max-w-2xl mx-auto">
            <section className="bg-white rounded-3xl p-6 border border-gray-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-gray-100">
                <h2 className="text-lg font-black text-[#3B0764] flex items-center gap-2">
                  <Settings className="w-5 h-5" />
                  <span>미니블로그 상단 프로필 &amp; 소개글 설정</span>
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">
                    메인 제목 (예: 꽃육점-HANOOK)
                  </label>
                  <input
                    type="text"
                    value={config.blogTitle}
                    onChange={e => setConfig({ ...config, blogTitle: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm font-bold"
                    placeholder="꽃육점-HANOOK"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">
                    제목 위 작은 한 줄 문구
                  </label>
                  <input
                    type="text"
                    value={config.topCaption || ''}
                    onChange={e => setConfig({ ...config, topCaption: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                    placeholder="정성을 다듬어 온기를 내어놓는 곳"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">
                  상단 소개글 (펜글씨·명조 감성 문구)
                </label>
                <textarea
                  rows={4}
                  value={config.introText}
                  onChange={e => setConfig({ ...config, introText: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-300 text-sm leading-relaxed"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={handleSaveConfig}
                  disabled={isSavingConfig}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#5B21B6] hover:bg-[#3B0764] text-white text-xs font-extrabold transition-colors shadow-xs"
                >
                  {configSaved ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>저장 완료!</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>프로필 설정 저장</span>
                    </>
                  )}
                </button>
              </div>
            </section>
          </div>
        )}

        {/* === 메뉴 4: 🔐 어드민 비밀번호 변경 (숫자 4자리) === */}
        {activeMenu === 'password' && (
          <div className="max-w-lg mx-auto">
            <section className="bg-white rounded-3xl p-6 sm:p-7 border border-gray-200 shadow-xs space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <h2 className="text-lg font-black text-[#2C221E] flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-[#5B21B6]" />
                  <span>어드민 비밀번호 변경</span>
                </h2>
                <button
                  type="button"
                  onClick={() => setShowPinText(prev => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 text-[11px] font-bold transition-colors"
                >
                  {showPinText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showPinText ? '숨기기' : '번호 보기'}</span>
                </button>
              </div>

              {/* 현재 보안 상태 표시 */}
              <div
                className={`rounded-2xl px-4 py-3 text-xs font-bold flex items-center gap-2.5 ${
                  customPinHash
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/70'
                    : 'bg-amber-50 text-amber-800 border border-amber-200/70'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <div>
                  {customPinHash ? (
                    <>
                      <span>현재 <b>숫자 4자리 비밀번호</b>가 적용되어 있습니다.</span>
                      {pinUpdatedAt && (
                        <span className="block text-[11px] text-emerald-700/80 font-medium mt-0.5">
                          최근 변경: {formatDate(pinUpdatedAt)}
                        </span>
                      )}
                    </>
                  ) : (
                    <span>현재 초기 비밀번호를 사용 중입니다. 간편한 <b>숫자 4자리</b>로 변경해 보세요.</span>
                  )}
                </div>
              </div>

              <form onSubmit={handleChangePin} className="space-y-4">
                <div>
                  <label className="block text-xs font-extrabold text-gray-700 mb-1.5">
                    현재 비밀번호
                  </label>
                  <input
                    type={showPinText ? 'text' : 'password'}
                    inputMode={customPinHash ? 'numeric' : 'text'}
                    maxLength={customPinHash ? 4 : 32}
                    value={currentPinInput}
                    onChange={e => {
                      const v = e.target.value;
                      setCurrentPinInput(customPinHash ? v.replace(/\D/g, '').slice(0, 4) : v);
                    }}
                    placeholder={customPinHash ? '현재 숫자 4자리 입력' : '현재 비밀번호 입력'}
                    className={`w-full px-4 py-3 rounded-xl border border-gray-300 focus:outline-none focus:border-[#5B21B6] focus:ring-2 focus:ring-purple-200 font-bold ${
                      customPinHash ? 'text-base tracking-[0.35em] placeholder:tracking-normal placeholder:text-xs' : 'text-sm'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-gray-700 mb-1.5">
                    새 비밀번호 (숫자 4자리)
                  </label>
                  <input
                    type={showPinText ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={4}
                    value={newPinInput}
                    onChange={e => setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="숫자 4자리 입력 (예: 0000)"
                    className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:outline-none focus:border-[#5B21B6] focus:ring-2 focus:ring-purple-200 text-base font-black tracking-[0.35em] placeholder:tracking-normal placeholder:text-xs placeholder:font-medium"
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-gray-700 mb-1.5">
                    새 비밀번호 확인 (숫자 4자리)
                  </label>
                  <input
                    type={showPinText ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={4}
                    value={confirmPinInput}
                    onChange={e => setConfirmPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="숫자 4자리 한 번 더 입력"
                    className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:outline-none focus:border-[#5B21B6] focus:ring-2 focus:ring-purple-200 text-base font-black tracking-[0.35em] placeholder:tracking-normal placeholder:text-xs placeholder:font-medium"
                  />
                  {newPinInput.length === 4 && confirmPinInput.length === 4 && (
                    <p
                      className={`text-[11.5px] font-bold mt-1.5 ${
                        newPinInput === confirmPinInput ? 'text-emerald-600' : 'text-red-500'
                      }`}
                    >
                      {newPinInput === confirmPinInput
                        ? '✓ 새 숫자 4자리가 일치합니다.'
                        : '새 비밀번호와 일치하지 않습니다.'}
                    </p>
                  )}
                </div>

                {pinChangeError && (
                  <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-bold text-red-600">
                    {pinChangeError}
                  </div>
                )}

                {pinChangeSuccess && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-3 text-xs font-bold text-emerald-700 space-y-2">
                    <div className="flex items-center gap-1.5">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>{pinChangeSuccess}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleLockNow}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-[11.5px] font-extrabold transition-colors"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>지금 잠금화면에서 새 번호 테스트하기</span>
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSavingPin || !authLoaded}
                  className="w-full py-3.5 rounded-2xl bg-[#3B0764] hover:bg-[#5B21B6] disabled:opacity-60 text-white font-black text-sm transition-colors shadow-sm flex items-center justify-center gap-2"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{isSavingPin ? '안전하게 저장 중...' : '숫자 4자리 비밀번호로 변경하기'}</span>
                </button>
              </form>

              <p className="text-[11px] text-gray-400 leading-relaxed pt-1">
                • 입력하신 비밀번호는 암호화(SHA-256)되어 저장되며, PC와 스마트폰 어디서 접속해도 바로 적용됩니다.
              </p>
            </section>
          </div>
        )}

        {/* === 메뉴 3: ✏️ 이야기 올리기 & 관리 === */}
        {activeMenu === 'posts' && (
          <div className="max-w-2xl mx-auto space-y-6">
            {/* 2. 오늘의 이야기 글쓰기 / 수정 박스 */}
            <section className="bg-white rounded-3xl p-6 border border-[#EAE2D6] shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-black text-[#2C221E] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#5B21B6]" />
              <span>
                {editingPostId ? '이야기 수정하기' : '오늘의 새 이야기 올리기'}
              </span>
            </h2>
            {editingPostId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-gray-100 text-gray-600 text-xs font-bold hover:bg-gray-200"
              >
                <X className="w-3.5 h-3.5" />
                <span>새 글쓰기로 전환</span>
              </button>
            )}
          </div>

          <form onSubmit={handleSavePost} className="space-y-4">
            {/* 사진 1장 업로드 & 자동 용량 최적화 */}
            <div>
              <label className="block text-xs font-extrabold text-gray-700 mb-1.5">
                사진 1장 올리기 (휴대폰 사진 자동 고화질 용량 최적화)
              </label>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />

              {!imageUrl ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isCompressing}
                  className="w-full py-8 px-4 rounded-2xl border-2 border-dashed border-purple-300 bg-purple-50/50 hover:bg-purple-50 text-[#5B21B6] flex flex-col items-center justify-center gap-2 transition-colors"
                >
                  <div className="w-12 h-12 rounded-2xl bg-purple-100 flex items-center justify-center">
                    <Camera className="w-6 h-6 text-[#5B21B6]" />
                  </div>
                  <span className="text-sm font-extrabold">
                    {isCompressing
                      ? '화질은 유지하고 용량을 줄이는 중...'
                      : '터치하여 휴대폰 사진 1장 선택하기'}
                  </span>
                  <span className="text-[11.5px] text-gray-500 font-medium">
                    수 MB 원본 사진도 선명한 화질 그대로 약 100KB 내외로 자동 조정됩니다
                  </span>
                </button>
              ) : (
                <div className="relative rounded-2xl overflow-hidden border-2 border-purple-200 bg-[#F5F0E8]">
                  <img
                    src={imageUrl}
                    alt="미리보기"
                    className="w-full max-h-[360px] object-contain mx-auto"
                  />
                  <div className="p-3 bg-white border-t border-gray-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full">
                      <Check className="w-3.5 h-3.5" />
                      {imageStats ? (
                        <span>
                          자동 최적화 완료: {imageStats.originalKB.toLocaleString()}KB &rarr;{' '}
                          <b>{imageStats.compressedKB.toLocaleString()}KB</b> ({imageStats.width}×
                          {imageStats.height})
                        </span>
                      ) : (
                        <span>사진 등록됨</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-purple-50 text-[#5B21B6] text-xs font-extrabold hover:bg-purple-100"
                      >
                        다른 사진 변경
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setImageUrl('');
                          setImageStats(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-red-50 text-red-600 text-xs font-extrabold hover:bg-red-100"
                      >
                        사진 빼기
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 제목 입력 */}
            <div>
              <label className="block text-xs font-extrabold text-gray-700 mb-1.5">
                이야기 제목 (선택)
              </label>
              <input
                type="text"
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="예) 오늘 아침 정성껏 우려낸 한우 곰탕과 신선한 꽃갈비살"
                className="w-full px-4 py-2.5 rounded-xl border border-gray-300 focus:outline-none focus:border-[#5B21B6] focus:ring-1 focus:ring-[#5B21B6] text-sm font-bold"
              />
            </div>

            {/* 본문 이야기 입력 */}
            <div>
              <label className="block text-xs font-extrabold text-gray-700 mb-1.5">
                오늘의 소소한 이야기
              </label>
              <textarea
                rows={5}
                value={content}
                onChange={e => setContent(e.target.value)}
                placeholder="단골 식구들에게 전하고 싶은 오늘의 매장 이야기나 기록하고 싶은 순간을 편하게 적어주세요."
                className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:outline-none focus:border-[#5B21B6] focus:ring-1 focus:ring-[#5B21B6] text-sm leading-relaxed"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting || isCompressing}
              className="w-full py-3.5 rounded-2xl bg-[#3B0764] hover:bg-[#5B21B6] text-white font-black text-sm sm:text-base transition-all shadow-md flex items-center justify-center gap-2"
            >
              <Plus className="w-5 h-5" />
              <span>
                {isSubmitting
                  ? '저장하는 중...'
                  : editingPostId
                  ? '수정 내용 저장하기'
                  : '미니블로그에 이야기 올리기'}
              </span>
            </button>
          </form>
        </section>

        {/* 3. 내가 올린 이야기 목록 (수정 / 삭제) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-base font-black text-[#2C221E]">
              등록된 이야기 관리 ({posts.length}개)
            </h3>
          </div>

          {isLoading ? (
            <p className="text-xs text-gray-500 py-6 text-center">불러오는 중...</p>
          ) : posts.length === 0 ? (
            <div className="bg-white rounded-2xl p-8 text-center border border-[#EAE2D6] text-xs text-gray-500">
              아직 등록된 이야기가 없습니다. 위에서 첫 이야기를 올려보세요!
            </div>
          ) : (
            <div className="space-y-3">
              {posts.map(post => (
                <div
                  key={post.id}
                  className="bg-white rounded-2xl p-3.5 sm:p-4 border border-[#EAE2D6] shadow-2xs flex items-center gap-3"
                >
                  {post.imageUrl ? (
                    <img
                      src={post.imageUrl}
                      alt={post.title}
                      className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-cover shrink-0 bg-gray-100 border border-gray-200"
                    />
                  ) : (
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-purple-50 text-purple-300 flex items-center justify-center shrink-0">
                      <ImageIcon className="w-6 h-6" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-[11px] text-gray-400 font-semibold flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {formatDate(post.created_at, post.dateLabel)}
                      </span>
                    </div>
                    {post.title && (
                      <p className="text-xs sm:text-sm font-black text-gray-900 truncate">
                        {post.title}
                      </p>
                    )}
                    <p className="text-[11.5px] sm:text-xs text-gray-600 line-clamp-2 mt-0.5 leading-relaxed break-keep">
                      {post.content}
                    </p>
                  </div>

                  <div className="flex flex-col gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEditClick(post)}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-purple-50 text-[#5B21B6] hover:bg-purple-100 text-[11.5px] font-extrabold transition-colors whitespace-nowrap"
                    >
                      <Edit3 className="w-3 h-3 shrink-0" />
                      <span>수정</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePost(post.id)}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 text-[11.5px] font-extrabold transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3 h-3 shrink-0" />
                      <span>삭제</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
          </div>
        )}
      </main>
    </div>
  );
}
