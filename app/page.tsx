'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

interface UserInfo {
  line_uid: string;
  name?: string | null;
  department?: string | null;
  location?: string | null;
  phone?: string | null;
  created_at?: string;
}

interface Ticket {
  id: number | string;
  created_at: string;
  description: string;
  status: string;
  line_uid: string;
  image_url?: string | null;
  user?: UserInfo | null;
}

interface ChatLog {
  id: number;
  created_at: string;
  line_uid?: string | null;
  question: string;
  answer?: string | null;
  file_tag?: string | null;
  is_answered: boolean;
}

interface DocChunk {
  id: number;
  content: string;
  metadata?: { source?: string } | null;
}

type TabKey = 'overview' | 'tickets' | 'docs' | 'logs' | 'users';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
);

// จัดหมวดหมู่ปัญหา IT อัตโนมัติจากรายละเอียดที่แจ้ง
function classifyTicketCategory(desc: string): string {
  const text = desc.toLowerCase();
  if (
    text.includes('hosxp') ||
    text.includes('jhcis') ||
    text.includes('his') ||
    text.includes('สั่งยา') ||
    text.includes('43')
  ) {
    return 'ระบบ HIS (HOSxP/JHCIS)';
  }
  if (
    text.includes('ปริ้น') ||
    text.includes('print') ||
    text.includes('คอม') ||
    text.includes('จอ') ||
    text.includes('เปิดไม่ติด') ||
    text.includes('เมาส์')
  ) {
    return 'อุปกรณ์คอมพิวเตอร์/ปริ้นเตอร์';
  }
  if (
    text.includes('เน็ต') ||
    text.includes('wifi') ||
    text.includes('lan') ||
    text.includes('internet') ||
    text.includes('เครือข่าย')
  ) {
    return 'เครือข่าย/Internet';
  }
  if (
    text.includes('รหัส') ||
    text.includes('login') ||
    text.includes('ล็อกอิน') ||
    text.includes('สิทธิ์') ||
    text.includes('password')
  ) {
    return 'รหัสผ่าน/สิทธิ์ใช้งาน';
  }
  return 'ปัญหาไอทีทั่วไป';
}

// ประเมินความเร่งด่วนจากคำสำคัญ
function isUrgentTicket(desc: string): boolean {
  const text = desc.toLowerCase();
  return (
    text.includes('ด่วน') ||
    text.includes('สั่งยาไม่ได้') ||
    text.includes('เปิดไม่ติด') ||
    text.includes('ล่ม') ||
    text.includes('เข้าระบบไม่ได้')
  );
}

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [adminEmail, setAdminEmail] = useState<string>('');
  const [todayInfo, setTodayInfo] = useState<{ dateStr: string; thaiLabel: string }>({
    dateStr: '',
    thaiLabel: '',
  });

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [chatLogs, setChatLogs] = useState<ChatLog[]>([]);
  const [docChunks, setDocChunks] = useState<DocChunk[]>([]);

  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Pending' | 'In Progress' | 'Resolved'>('ALL');
  const [dateFilter, setDateFilter] = useState<'ALL' | 'TODAY'>('ALL');

  // State สำหรับหน้าต่างสอนบอท (Train Modal)
  const [trainTarget, setTrainTarget] = useState<ChatLog | null>(null);
  const [trainQuestion, setTrainQuestion] = useState('');
  const [trainAnswer, setTrainAnswer] = useState('');
  const [trainingLoading, setTrainingLoading] = useState(false);

  const fetchAllData = async () => {
    const [ticketsRes, usersRes, logsRes, docsRes] = await Promise.all([
      supabase.from('tickets').select('*').order('created_at', { ascending: false }),
      supabase.from('users').select('*'),
      supabase.from('chat_logs').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('documents_43').select('id, content, metadata').order('id', { ascending: true }).limit(100),
    ]);

    const usersList = (usersRes.data || []) as UserInfo[];
    setUsers(usersList);

    const userMap: Record<string, UserInfo> = {};
    usersList.forEach((u) => {
      userMap[u.line_uid] = u;
    });

    const typedTickets = ((ticketsRes.data || []) as Ticket[]).map((t) => ({
      ...t,
      user: userMap[t.line_uid] || null,
    }));
    setTickets(typedTickets);

    if (logsRes.data) setChatLogs(logsRes.data as ChatLog[]);
    if (docsRes.data) setDocChunks(docsRes.data as DocChunk[]);
  };

  useEffect(() => {
    let isMounted = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const now = new Date();
    setTodayInfo({
      dateStr: now.toDateString(),
      thaiLabel: now.toLocaleDateString('th-TH', {
        day: 'numeric',
        month: 'short',
        year: '2-digit',
      }),
    });

    const init = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        window.location.replace('/login');
        return;
      }

      if (!isMounted) return;
      setAdminEmail(session.user.email || 'แอดมินระบบ IT');
      setCheckingAuth(false);

      await fetchAllData();

      channel = supabase
        .channel('realtime-dashboard')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tickets' }, () => {
          fetchAllData();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_logs' }, () => {
          fetchAllData();
        })
        .subscribe();
    };

    init();

    return () => {
      isMounted = false;
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.replace('/login');
  };

  const updateStatus = async (ticket: Ticket, newStatus: string, closeAfter: boolean = true) => {
    await supabase.from('tickets').update({ status: newStatus }).eq('id', ticket.id);
    await fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lineUid: ticket.line_uid,
        status: newStatus,
        description: ticket.description,
      }),
    });

    setTickets((prev) =>
      prev.map((t) => (t.id === ticket.id ? { ...t, status: newStatus } : t))
    );

    if (closeAfter) {
      setSelectedTicket(null);
    } else {
      setSelectedTicket((prev) => (prev ? { ...prev, status: newStatus } : null));
    }
  };

  const handleViewDetails = (ticket: Ticket) => {
    setSelectedTicket(ticket);
    if (ticket.status === 'Pending') {
      updateStatus(ticket, 'In Progress', false);
    }
  };

  const openTrainModal = (log: ChatLog) => {
    setTrainTarget(log);
    setTrainQuestion(log.question);
    setTrainAnswer('');
  };

  const handleTrainSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trainQuestion.trim() || !trainAnswer.trim()) return;
    setTrainingLoading(true);
    try {
      const res = await fetch('/api/train', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          logId: trainTarget?.id,
          question: trainQuestion.trim(),
          answer: trainAnswer.trim(),
        }),
      });
      if (!res.ok) throw new Error('บันทึกไม่สำเร็จ');
      setTrainTarget(null);
      await fetchAllData();
    } catch {
      alert('เกิดข้อผิดพลาดในการสอนบอท กรุณาลองใหม่อีกครั้ง');
    } finally {
      setTrainingLoading(false);
    }
  };

  const handleExportCSV = () => {
    const headers = ['ID', 'เวลาแจ้ง', 'ชื่อผู้แจ้ง', 'กลุ่มงาน', 'สถานที่', 'เบอร์โทร', 'รายละเอียด', 'สถานะ'];
    const rows = filteredTickets.map((t) => [
      t.id,
      new Date(t.created_at).toLocaleString('th-TH'),
      t.user?.name || 'ยังไม่ระบุชื่อ',
      t.user?.department || '-',
      t.user?.location || '-',
      t.user?.phone || '-',
      `"${(t.description || '').replace(/"/g, '""')}"`,
      t.status === 'Pending' ? 'รอดำเนินการ' : t.status === 'In Progress' ? 'กำลังแก้ไข' : 'ปิดงานแล้ว',
    ]);
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `it-helpdesk-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // คำนวณสถิติ KPI และข้อมูลกราฟ
  const stats = useMemo(() => {
    const todayTickets = todayInfo.dateStr
      ? tickets.filter((t) => new Date(t.created_at).toDateString() === todayInfo.dateStr)
      : [];
    const baseTickets = dateFilter === 'TODAY' ? todayTickets : tickets;

    const pendingCount = baseTickets.filter((t) => t.status === 'Pending').length;
    const progressCount = baseTickets.filter((t) => t.status === 'In Progress').length;
    const resolvedCount = baseTickets.filter((t) => t.status === 'Resolved').length;

    const totalQueries = chatLogs.length;
    const answeredQueries = chatLogs.filter((l) => l.is_answered).length;
    const answerRate = totalQueries > 0 ? ((answeredQueries / totalQueries) * 100).toFixed(1) : '100.0';

    // นับอันดับแฟ้ม 43 แฟ้มที่ถูกค้นสูงสุด
    const fileCounts: Record<string, number> = {};
    chatLogs.forEach((l) => {
      const tag = l.file_tag || 'ทั่วไป / อื่นๆ';
      fileCounts[tag] = (fileCounts[tag] || 0) + 1;
    });
    const topFiles = Object.entries(fileCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    // นับสัดส่วนหมวดหมู่ปัญหา IT
    const catCounts: Record<string, number> = {};
    tickets.forEach((t) => {
      const cat = classifyTicketCategory(t.description || '');
      catCounts[cat] = (catCounts[cat] || 0) + 1;
    });
    const totalCat = tickets.length || 1;
    const palette = ['#1E40AF', '#2563EB', '#60A5FA', '#93C5FD', '#CBD5E1'];
    const categoryStats = Object.entries(catCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count], idx) => ({
        name,
        count,
        percent: Math.round((count / totalCat) * 100),
        color: palette[idx % palette.length],
      }));

    const unansweredLogs = chatLogs.filter((l) => !l.is_answered).slice(0, 5);

    return {
      totalUsers: users.length,
      registeredUsers: users.filter((u) => u.name).length,
      totalQueries,
      totalBaseTickets: baseTickets.length,
      pendingCount,
      progressCount,
      resolvedCount,
      answerRate,
      topFiles,
      categoryStats,
      unansweredLogs,
    };
  }, [tickets, users, chatLogs, dateFilter, todayInfo.dateStr]);

  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (dateFilter === 'TODAY' && todayInfo.dateStr) {
        const isToday = new Date(t.created_at).toDateString() === todayInfo.dateStr;
        if (!isToday) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchDesc = t.description?.toLowerCase().includes(q);
        const matchName = t.user?.name?.toLowerCase().includes(q);
        const matchDept = t.user?.department?.toLowerCase().includes(q);
        const matchId = String(t.id).includes(q);
        return matchDesc || matchName || matchDept || matchId;
      }
      return true;
    });
  }, [tickets, statusFilter, dateFilter, searchQuery, todayInfo.dateStr]);

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F7FA] text-gray-500 font-sans">
        กำลังตรวจสอบสิทธิ์การเข้าใช้งาน...
      </div>
    );
  }

  // สร้างเส้นรอบวง Donut Chart ด้วย SVG
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let cumulativePercent = 0;

  return (
    <div className="min-h-screen flex bg-[#F4F7FA] font-sans text-gray-800">
      {/* ================= Sidebar ซ้าย ================= */}
      <aside className="w-64 bg-[#0F294A] text-white flex flex-col shrink-0 shadow-xl">
        <div className="p-5 border-b border-white/10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-500 flex items-center justify-center font-bold text-lg shadow">
            IT
          </div>
          <div>
            <p className="font-bold text-sm leading-tight">ระบบผู้ช่วย LINE OA:</p>
            <p className="text-xs text-blue-200">43 แฟ้ม &amp; แจ้งซ่อม IT</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1.5 text-sm">
          <button
            onClick={() => setActiveTab('overview')}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-colors cursor-pointer ${
              activeTab === 'overview'
                ? 'bg-[#2563EB] text-white shadow-md'
                : 'text-blue-100 hover:bg-white/10'
            }`}
          >
            <span>📊</span> ภาพรวมระบบ (Dashboard)
          </button>

          <button
            onClick={() => setActiveTab('tickets')}
            className={`w-full flex items-center justify-between px-4 py-3 rounded-xl font-medium transition-colors cursor-pointer ${
              activeTab === 'tickets'
                ? 'bg-[#2563EB] text-white shadow-md'
                : 'text-blue-100 hover:bg-white/10'
            }`}
          >
            <span className="flex items-center gap-3">
              <span>🛠️</span> จัดการงานแจ้งซ่อม
            </span>
            {stats.pendingCount > 0 && (
              <span className="bg-red-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">
                {stats.pendingCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('docs')}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-colors cursor-pointer ${
              activeTab === 'docs'
                ? 'bg-[#2563EB] text-white shadow-md'
                : 'text-blue-100 hover:bg-white/10'
            }`}
          >
            <span>📚</span> ข้อมูล 43 แฟ้ม ({docChunks.length})
          </button>

          <button
            onClick={() => setActiveTab('logs')}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-colors cursor-pointer ${
              activeTab === 'logs'
                ? 'bg-[#2563EB] text-white shadow-md'
                : 'text-blue-100 hover:bg-white/10'
            }`}
          >
            <span>💬</span> ประวัติการค้นหา ({chatLogs.length})
          </button>

          <button
            onClick={() => setActiveTab('users')}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-colors cursor-pointer ${
              activeTab === 'users'
                ? 'bg-[#2563EB] text-white shadow-md'
                : 'text-blue-100 hover:bg-white/10'
            }`}
          >
            <span>👥</span> ผู้ใช้งาน &amp; การลงทะเบียน
          </button>
        </nav>

        <div className="p-4 border-t border-white/10 text-xs text-blue-200 space-y-1">
          <p className="font-semibold text-white">กลุ่มงานสุขภาพดิจิทัล</p>
          <p>สำนักงานสาธารณสุขจังหวัดขอนแก่น</p>
        </div>
      </aside>

      {/* ================= พื้นที่เนื้อหาหลัก ================= */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navbar */}
        <header className="bg-white border-b border-gray-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-bold text-gray-800 text-base">
              ระบบผู้ช่วย LINE OA: 43 แฟ้ม &amp; แจ้งซ่อม IT
            </h1>
            <div className="flex items-center gap-2 text-xs text-emerald-600 font-medium mt-0.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              LINE OA: ออนไลน์ (Online)
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อผู้แจ้ง, กลุ่มงาน, อาการ..."
                className="w-64 pl-9 pr-3 py-1.5 text-sm bg-gray-100 border border-gray-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500"
              />
              <span className="absolute left-3 top-2 text-gray-400 text-xs">🔍</span>
            </div>

            <button
              onClick={handleExportCSV}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg shadow-sm cursor-pointer"
            >
              📥 Export CSV
            </button>

            <span className="text-xs font-medium text-gray-600 bg-gray-100 px-3 py-1.5 rounded-lg border border-gray-200">
              👤 {adminEmail}
            </span>

            <button
              onClick={handleLogout}
              className="px-3 py-1.5 bg-red-500 hover:bg-red-600 text-white text-xs font-semibold rounded-lg shadow-sm cursor-pointer"
            >
              ออกจากระบบ
            </button>
          </div>
        </header>

        {/* Main Body */}
        <main className="p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {/* ==================== TAB 1: ภาพรวมระบบ (OVERVIEW) ==================== */}
          {activeTab === 'overview' && (
            <>
              {/* Title & Filter */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-bold text-gray-800">ภาพรวมระบบ</h2>
                <div className="flex items-center gap-2 bg-white p-1 rounded-lg border border-gray-200 shadow-sm text-xs">
                  <button
                    onClick={() => setDateFilter('ALL')}
                    className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                      dateFilter === 'ALL' ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    ข้อมูลทั้งหมด
                  </button>
                  <button
                    onClick={() => setDateFilter('TODAY')}
                    className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                      dateFilter === 'TODAY' ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    ข้อมูลวันนี้ {todayInfo.thaiLabel ? `(${todayInfo.thaiLabel})` : ''}
                  </button>
                </div>
              </div>

              {/* KPI Cards 5 ใบ */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm">
                  <p className="text-xs font-semibold text-gray-500">ผู้ใช้งาน LINE OA ทั้งหมด</p>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-gray-900">
                      {stats.totalUsers.toLocaleString()} คน
                    </span>
                    <span className="text-[11px] font-semibold bg-emerald-50 text-emerald-600 px-2 py-0.5 rounded-full">
                      ลงทะเบียน {stats.registeredUsers}
                    </span>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm">
                  <p className="text-xs font-semibold text-gray-500">การสืบค้น 43 แฟ้ม (สะสม)</p>
                  <div className="mt-2">
                    <span className="text-2xl font-extrabold text-gray-900">
                      {stats.totalQueries.toLocaleString()} ครั้ง
                    </span>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm">
                  <p className="text-xs font-semibold text-gray-500">
                    {dateFilter === 'TODAY' ? 'ใบงานแจ้งซ่อมวันนี้' : 'ใบงานแจ้งซ่อมทั้งหมด'}
                  </p>
                  <div className="mt-1.5">
                    <span className="text-2xl font-extrabold text-gray-900">
                      {stats.totalBaseTickets} รายการ
                    </span>
                    <p className="text-[11px] mt-1 font-medium">
                      <span className="text-red-600">ใหม่ {stats.pendingCount}</span> |{' '}
                      <span className="text-amber-600">กำลังทำ {stats.progressCount}</span> |{' '}
                      <span className="text-emerald-600">เสร็จแล้ว {stats.resolvedCount}</span>
                    </p>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-gray-500">อัตราการตอบกลับของบอท</p>
                    <p className="text-2xl font-extrabold text-gray-900 mt-2">{stats.answerRate}%</p>
                  </div>
                  <div className="w-11 h-11 rounded-full border-4 border-blue-600 flex items-center justify-center text-[10px] font-bold text-blue-700">
                    AI
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm">
                  <p className="text-xs font-semibold text-gray-500">ฐานความรู้ 43 แฟ้ม</p>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-2xl font-extrabold text-gray-900">{docChunks.length}</span>
                    <span className="text-sm font-semibold text-blue-600">ชุดข้อมูล</span>
                  </div>
                </div>
              </div>

              {/* Charts Row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* กราฟซ้าย: แฟ้ม 43 แฟ้มที่ถูกค้นสูงสุด */}
                <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm">
                  <h3 className="font-bold text-gray-800 text-sm mb-4">
                    แฟ้ม 43 แฟ้มที่ถูกค้นสูงสุด
                  </h3>
                  {stats.topFiles.length === 0 ? (
                    <div className="h-44 flex items-center justify-center text-xs text-gray-400">
                      ยังไม่มีประวัติการสืบค้น 43 แฟ้ม (ลองทักถามบอทใน LINE เพื่อเก็บสถิติ)
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      {stats.topFiles.map(([fileName, count]) => {
                        const maxVal = stats.topFiles[0][1] || 1;
                        const widthPct = Math.max(12, Math.round((count / maxVal) * 100));
                        return (
                          <div key={fileName} className="flex items-center gap-3 text-xs">
                            <span className="w-28 font-semibold text-gray-700 truncate text-right">
                              {fileName}
                            </span>
                            <div className="flex-1 bg-gray-100 rounded-md h-6 overflow-hidden">
                              <div
                                className="bg-[#2563EB] h-full rounded-md transition-all duration-500"
                                style={{ width: `${widthPct}%` }}
                              />
                            </div>
                            <span className="w-10 font-bold text-gray-700">{count}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* กราฟขวา: ปัญหา IT ที่แจ้งมากที่สุด (Donut Chart) */}
                <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm">
                  <h3 className="font-bold text-gray-800 text-sm mb-4">
                    ปัญหา IT ที่แจ้งมากที่สุด
                  </h3>
                  {tickets.length === 0 ? (
                    <div className="h-44 flex items-center justify-center text-xs text-gray-400">
                      ยังไม่มีข้อมูลใบงานแจ้งซ่อมในระบบ
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-8">
                      <svg width="144" height="144" viewBox="0 0 144 144" className="-rotate-90 shrink-0">
                        {stats.categoryStats.map((item) => {
                          const strokeDasharray = `${(item.percent / 100) * circumference} ${circumference}`;
                          const strokeDashoffset = -((cumulativePercent / 100) * circumference);
                          cumulativePercent += item.percent;
                          return (
                            <circle
                              key={item.name}
                              cx="72"
                              cy="72"
                              r={radius}
                              fill="transparent"
                              stroke={item.color}
                              strokeWidth="22"
                              strokeDasharray={strokeDasharray}
                              strokeDashoffset={strokeDashoffset}
                            />
                          );
                        })}
                      </svg>

                      <div className="space-y-2 text-xs w-full max-w-xs">
                        {stats.categoryStats.map((item) => (
                          <div key={item.name} className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 truncate">
                              <span
                                className="w-3 h-3 rounded-sm shrink-0"
                                style={{ backgroundColor: item.color }}
                              />
                              <span className="text-gray-700 truncate">{item.name}</span>
                            </div>
                            <span className="font-bold text-gray-800 shrink-0">
                              {item.percent}% ({item.count})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Row: คิวงานแจ้งซ่อมล่าสุด + คำค้นหาที่บอทตอบไม่ได้ */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* ซ้าย 2 คอลัมน์: รายการแจ้งซ่อม IT (คิวงานล่าสุด) */}
                <div className="lg:col-span-2 bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                  <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                    <h3 className="font-bold text-gray-800 text-sm">
                      รายการแจ้งซ่อม IT (คิวงานล่าสุด)
                    </h3>
                    <button
                      onClick={() => setActiveTab('tickets')}
                      className="text-xs text-blue-600 hover:underline font-semibold cursor-pointer"
                    >
                      ดูทั้งหมด →
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="min-w-full text-xs">
                      <thead className="bg-gray-50 text-gray-600 border-b border-gray-100">
                        <tr>
                          <th className="py-3 px-4 text-left font-semibold">ID</th>
                          <th className="py-3 px-4 text-left font-semibold">เวลาที่แจ้ง</th>
                          <th className="py-3 px-4 text-left font-semibold">ผู้แจ้ง / แผนก</th>
                          <th className="py-3 px-4 text-left font-semibold">รายละเอียดปัญหา</th>
                          <th className="py-3 px-4 text-center font-semibold">ความเร่งด่วน</th>
                          <th className="py-3 px-4 text-center font-semibold">สถานะ</th>
                          <th className="py-3 px-4 text-center font-semibold">จัดการ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {filteredTickets.slice(0, 6).map((ticket) => {
                          const urgent = isUrgentTicket(ticket.description || '');
                          return (
                            <tr key={ticket.id} className="hover:bg-blue-50/40">
                              <td className="py-3 px-4 font-bold text-gray-700">#{ticket.id}</td>
                              <td className="py-3 px-4 text-gray-500 whitespace-nowrap">
                                {new Date(ticket.created_at).toLocaleString('th-TH', {
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                })}
                              </td>
                              <td className="py-3 px-4">
                                <p className="font-semibold text-gray-800">
                                  {ticket.user?.name || 'ยังไม่ระบุชื่อ'}
                                </p>
                                <p className="text-[11px] text-gray-500">
                                  {ticket.user?.department || '-'}
                                </p>
                              </td>
                              <td className="py-3 px-4 max-w-[200px]">
                                <p className="truncate font-medium text-gray-800">
                                  {ticket.description}
                                </p>
                                {ticket.image_url && (
                                  <span className="text-[10px] text-blue-600">📎 มีรูปภาพแนบ</span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-center">
                                <span
                                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                    urgent
                                      ? 'bg-red-500 text-white'
                                      : 'bg-amber-400 text-gray-900'
                                  }`}
                                >
                                  {urgent ? 'ด่วนมาก' : 'ปกติ'}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-center">
                                <span
                                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold inline-block ${
                                    ticket.status === 'Pending'
                                      ? 'bg-gray-500 text-white'
                                      : ticket.status === 'In Progress'
                                      ? 'bg-orange-500 text-white'
                                      : 'bg-emerald-600 text-white'
                                  }`}
                                >
                                  {ticket.status === 'Pending'
                                    ? 'รอดำเนินการ'
                                    : ticket.status === 'In Progress'
                                    ? 'กำลังแก้ไข'
                                    : 'ปิดงานแล้ว'}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-center">
                                <button
                                  onClick={() => handleViewDetails(ticket)}
                                  className="bg-[#2563EB] hover:bg-blue-700 text-white px-3 py-1.5 rounded-lg text-[11px] font-semibold shadow-sm whitespace-nowrap cursor-pointer"
                                >
                                  รับงาน / อัปเดตผ่าน LINE
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* ขวา 1 คอลัมน์: คำค้นหาที่บอทตอบไม่ได้ (Unanswered Queries) */}
                <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 flex flex-col">
                  <h3 className="font-bold text-gray-800 text-sm mb-3">
                    คำค้นหาที่บอทตอบไม่ได้ (Unanswered Queries)
                  </h3>
                  {stats.unansweredLogs.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-xs text-gray-400 text-center py-8">
                      ยังไม่มีคำถามที่บอทตอบไม่ได้ในขณะนี้
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-100">
                      {stats.unansweredLogs.map((log) => (
                        <div key={log.id} className="py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-gray-800 truncate">
                              {log.question}
                            </p>
                            <p className="text-[10px] text-gray-400">
                              {new Date(log.created_at).toLocaleString('th-TH', {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}
                            </p>
                          </div>
                          <button
                            onClick={() => openTrainModal(log)}
                            className="shrink-0 bg-[#2563EB] hover:bg-blue-700 text-white text-[11px] font-semibold px-3 py-1.5 rounded-lg shadow-sm cursor-pointer"
                          >
                            สอนบอท (Train)
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* ==================== TAB 2: จัดการงานแจ้งซ่อม ==================== */}
          {activeTab === 'tickets' && (
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="p-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-bold text-gray-800 text-base">
                  รายการใบงานแจ้งซ่อม IT ทั้งหมด ({filteredTickets.length})
                </h2>
                <div className="flex items-center gap-2 text-xs">
                  {(['ALL', 'Pending', 'In Progress', 'Resolved'] as const).map((st) => (
                    <button
                      key={st}
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                        statusFilter === st
                          ? 'bg-blue-600 text-white'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      {st === 'ALL'
                        ? 'ทั้งหมด'
                        : st === 'Pending'
                        ? 'รอดำเนินการ'
                        : st === 'In Progress'
                        ? 'กำลังแก้ไข'
                        : 'ปิดงานแล้ว'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-blue-50 text-gray-700 border-b border-blue-100">
                    <tr>
                      <th className="py-3.5 px-5 text-left font-semibold">ID</th>
                      <th className="py-3.5 px-5 text-left font-semibold">เวลาแจ้ง</th>
                      <th className="py-3.5 px-5 text-left font-semibold">ผู้แจ้ง / กลุ่มงาน</th>
                      <th className="py-3.5 px-5 text-left font-semibold">รายละเอียด</th>
                      <th className="py-3.5 px-5 text-center font-semibold">สถานะ</th>
                      <th className="py-3.5 px-5 text-center font-semibold">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredTickets.map((ticket) => (
                      <tr key={ticket.id} className="hover:bg-blue-50/40">
                        <td className="py-3.5 px-5 font-bold">#{ticket.id}</td>
                        <td className="py-3.5 px-5 text-gray-600 whitespace-nowrap">
                          {new Date(ticket.created_at).toLocaleString('th-TH', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="py-3.5 px-5">
                          <p className="font-semibold">{ticket.user?.name || 'ยังไม่ระบุชื่อ'}</p>
                          <p className="text-xs text-gray-500">{ticket.user?.department || '-'}</p>
                        </td>
                        <td className="py-3.5 px-5 max-w-md">
                          <p className="truncate">{ticket.description}</p>
                          {ticket.image_url && (
                            <span className="text-xs text-blue-600">📎 มีรูปภาพแนบ</span>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-center">
                          <span
                            className={`px-3 py-1 text-xs font-bold rounded-full inline-block w-28 ${
                              ticket.status === 'Pending'
                                ? 'bg-red-100 text-red-700'
                                : ticket.status === 'In Progress'
                                ? 'bg-yellow-100 text-yellow-700'
                                : 'bg-green-100 text-green-700'
                            }`}
                          >
                            {ticket.status === 'Pending'
                              ? 'รอดำเนินการ'
                              : ticket.status === 'In Progress'
                              ? 'กำลังแก้ไข'
                              : 'ปิดงานแล้ว'}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-center">
                          <button
                            onClick={() => handleViewDetails(ticket)}
                            className="bg-gray-800 hover:bg-gray-700 text-white px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                          >
                            ดูข้อมูล / ปิดงาน
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ==================== TAB 3: ข้อมูล 43 แฟ้ม ==================== */}
          {activeTab === 'docs' && (
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-gray-800 text-base">
                    ฐานความรู้โครงสร้างข้อมูล 43 แฟ้มในระบบ ({docChunks.length} ชุดข้อมูล)
                  </h2>
                  <p className="text-xs text-gray-500">
                    ข้อมูลที่ใช้สำหรับให้ AI RAG ค้นหาและตอบคำถามเจ้าหน้าที่ผ่าน LINE OA
                  </p>
                </div>
                <button
                  onClick={() => {
                    setTrainQuestion('');
                    setTrainAnswer('');
                    setTrainTarget({ id: 0, created_at: '', question: '', is_answered: false });
                  }}
                  className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-4 py-2 rounded-lg cursor-pointer"
                >
                  + เพิ่มความรู้ให้บอท
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {docChunks.map((doc) => (
                  <div key={doc.id} className="p-3.5 rounded-lg border border-gray-200 bg-gray-50 text-xs space-y-1.5">
                    <div className="flex justify-between text-[11px] font-semibold text-blue-700">
                      <span>#{doc.id}</span>
                      <span>{doc.metadata?.source || '43-files-standard'}</span>
                    </div>
                    <p className="text-gray-700 line-clamp-4 whitespace-pre-wrap">{doc.content}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ==================== TAB 4: ประวัติการค้นหา ==================== */}
          {activeTab === 'logs' && (
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="p-5 border-b border-gray-100">
                <h2 className="font-bold text-gray-800 text-base">
                  ประวัติการถาม-ตอบ AI 43 แฟ้ม ({chatLogs.length} รายการล่าสุด)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead className="bg-gray-50 text-gray-600 border-b">
                    <tr>
                      <th className="py-3 px-4 text-left">เวลา</th>
                      <th className="py-3 px-4 text-left">หมวดแฟ้ม</th>
                      <th className="py-3 px-4 text-left">คำถามจากเจ้าหน้าที่</th>
                      <th className="py-3 px-4 text-left">คำตอบของบอท</th>
                      <th className="py-3 px-4 text-center">สถานะการตอบ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {chatLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-gray-50">
                        <td className="py-3 px-4 whitespace-nowrap text-gray-500">
                          {new Date(log.created_at).toLocaleString('th-TH', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="py-3 px-4 font-semibold text-blue-700">{log.file_tag || '-'}</td>
                        <td className="py-3 px-4 font-medium max-w-xs">{log.question}</td>
                        <td className="py-3 px-4 text-gray-600 max-w-md truncate">{log.answer || '-'}</td>
                        <td className="py-3 px-4 text-center">
                          {log.is_answered ? (
                            <span className="bg-emerald-100 text-emerald-700 px-2.5 py-1 rounded-full font-bold">
                              ตอบสำเร็จ
                            </span>
                          ) : (
                            <button
                              onClick={() => openTrainModal(log)}
                              className="bg-blue-600 text-white px-2.5 py-1 rounded-full font-bold cursor-pointer"
                            >
                              สอนบอท
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ==================== TAB 5: ผู้ใช้งาน & การลงทะเบียน ==================== */}
          {activeTab === 'users' && (
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="p-5 border-b border-gray-100">
                <h2 className="font-bold text-gray-800 text-base">
                  รายชื่อเจ้าหน้าที่ผู้ใช้งาน LINE OA ({users.length} บัญชี)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-50 text-gray-600 border-b">
                    <tr>
                      <th className="py-3 px-5 text-left">ชื่อ-นามสกุล</th>
                      <th className="py-3 px-5 text-left">กลุ่มงาน / แผนก</th>
                      <th className="py-3 px-5 text-left">สถานที่ / ห้อง</th>
                      <th className="py-3 px-5 text-left">เบอร์โทรศัพท์</th>
                      <th className="py-3 px-5 text-center">สถานะลงทะเบียน</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {users.map((u) => (
                      <tr key={u.line_uid} className="hover:bg-gray-50">
                        <td className="py-3 px-5 font-semibold">{u.name || '(ยังไม่ระบุชื่อ)'}</td>
                        <td className="py-3 px-5 text-gray-600">{u.department || '-'}</td>
                        <td className="py-3 px-5 text-gray-600">{u.location || '-'}</td>
                        <td className="py-3 px-5 text-blue-600">{u.phone || '-'}</td>
                        <td className="py-3 px-5 text-center">
                          <span
                            className={`px-3 py-1 rounded-full text-xs font-bold ${
                              u.name
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-gray-100 text-gray-500'
                            }`}
                          >
                            {u.name ? 'ลงทะเบียนแล้ว' : 'ยังไม่ลงทะเบียน'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* ================= Modal รายละเอียดใบงานแจ้งซ่อม ================= */}
      {selectedTicket && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full flex flex-col max-h-[90vh] overflow-hidden">
            <div className="bg-gradient-to-r from-blue-600 to-blue-800 px-6 py-4 flex justify-between items-center shrink-0">
              <h2 className="text-white font-bold text-lg">
                รายละเอียดการแจ้งปัญหา #{selectedTicket.id}
              </h2>
              <button
                onClick={() => setSelectedTicket(null)}
                className="text-white/80 hover:text-white text-3xl leading-none cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <span className="text-gray-500">ชื่อ-นามสกุล: </span>
                  <span className="font-semibold">{selectedTicket.user?.name || 'ยังไม่ลงทะเบียน'}</span>
                </div>
                <div>
                  <span className="text-gray-500">กลุ่มงาน: </span>
                  <span className="font-semibold">{selectedTicket.user?.department || '-'}</span>
                </div>
                <div>
                  <span className="text-gray-500">สถานที่: </span>
                  <span className="font-semibold">{selectedTicket.user?.location || '-'}</span>
                </div>
                <div>
                  <span className="text-gray-500">เบอร์โทร: </span>
                  {selectedTicket.user?.phone ? (
                    <a
                      href={`tel:${selectedTicket.user.phone}`}
                      className="font-semibold text-blue-600 hover:underline"
                    >
                      {selectedTicket.user.phone}
                    </a>
                  ) : (
                    <span>-</span>
                  )}
                </div>
              </div>

              <div className="flex justify-between items-start gap-4">
                <div className="flex-1">
                  <p className="text-xs font-semibold text-gray-500 mb-1.5">อาการที่แจ้ง:</p>
                  <p className="text-base text-gray-800 bg-blue-50/60 p-4 rounded-xl border border-blue-100 whitespace-pre-wrap">
                    {selectedTicket.description}
                  </p>
                </div>
                <span
                  className={`px-3.5 py-1.5 text-xs font-bold rounded-full shrink-0 mt-5 ${
                    selectedTicket.status === 'Pending'
                      ? 'bg-red-100 text-red-700'
                      : selectedTicket.status === 'In Progress'
                      ? 'bg-yellow-100 text-yellow-700'
                      : 'bg-green-100 text-green-700'
                  }`}
                >
                  {selectedTicket.status === 'Pending'
                    ? 'รอดำเนินการ'
                    : selectedTicket.status === 'In Progress'
                    ? 'รับเรื่องแล้ว'
                    : 'ปิดงานแล้ว'}
                </span>
              </div>

              {selectedTicket.image_url && (
                <div>
                  <p className="text-xs font-semibold text-gray-500 mb-1.5">ภาพประกอบ:</p>
                  <div className="bg-gray-50 rounded-xl p-2 border border-gray-200 flex justify-center">
                    <img
                      src={selectedTicket.image_url}
                      alt="รูปประกอบ"
                      className="max-w-full max-h-[38vh] object-contain rounded-lg"
                    />
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-gray-100">
                {selectedTicket.status !== 'Resolved' ? (
                  <button
                    onClick={() => updateStatus(selectedTicket, 'Resolved', true)}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-3.5 rounded-xl font-bold text-base shadow-md cursor-pointer"
                  >
                    ซ่อมเสร็จแล้ว (คลิกเพื่อปิดงานและแจ้งเตือน LINE)
                  </button>
                ) : (
                  <div className="w-full text-center text-emerald-700 font-bold py-3.5 bg-emerald-50 rounded-xl border border-emerald-200">
                    เคสนี้ได้รับการแก้ไขและปิดงานเรียบร้อยแล้ว
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= Modal สอนบอท (Train Bot) ================= */}
      {trainTarget && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleTrainSubmit}
            className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden"
          >
            <div className="bg-[#0F294A] px-6 py-4 flex justify-between items-center">
              <h3 className="text-white font-bold text-base">สอนบอทเพิ่มฐานความรู้ 43 แฟ้ม</h3>
              <button
                type="button"
                onClick={() => setTrainTarget(null)}
                className="text-white/80 hover:text-white text-2xl cursor-pointer"
              >
                &times;
              </button>
            </div>
            <div className="p-6 space-y-4 text-sm">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">คำถามจากเจ้าหน้าที่</label>
                <input
                  type="text"
                  required
                  value={trainQuestion}
                  onChange={(e) => setTrainQuestion(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">
                  คำตอบมาตรฐานที่ต้องการให้บอทตอบ
                </label>
                <textarea
                  rows={4}
                  required
                  value={trainAnswer}
                  onChange={(e) => setTrainAnswer(e.target.value)}
                  placeholder="ระบุคำอธิบาย รหัสมาตรฐาน หรือเงื่อนไขของฟิลด์ให้ชัดเจน..."
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTrainTarget(null)}
                  className="px-4 py-2 rounded-lg bg-gray-100 text-gray-700 font-semibold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={trainingLoading}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {trainingLoading ? 'กำลังบันทึกเวกเตอร์...' : 'บันทึกและสอนบอท'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}