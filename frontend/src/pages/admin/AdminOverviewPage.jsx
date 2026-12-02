import { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  FileEdit,
  Heart,
  LayoutDashboard,
  Mail,
  MessageSquare,
  Star,
  Users,
} from 'lucide-react';
import AdminPageHeader from '../../components/AdminPageHeader';
import useCountUp from '../../hooks/useCountUp';
import { getAdminDashboard } from '../../services/adminService';
import { useLanguage } from '../../context/LanguageContext';

function AdminKpiCard({ label, value, loading, icon: Icon, index }) {
  const animated = useCountUp(loading ? null : Number(value ?? 0));
  return (
    <div
      style={{ animationDelay: `${index * 55}ms` }}
      className="animate-fade-up group relative overflow-hidden flex h-full flex-col justify-between rounded-xl border border-navy-900/10 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-gold-500/60 hover:shadow-lg"
    >
      <div className="gold-shimmer-bar absolute inset-x-0 top-0 h-0.5 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-navy-800/70">
          {label}
        </span>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ivory border border-gold-500/25 text-gold-600 transition-all duration-300 group-hover:scale-110 group-hover:bg-navy-900 group-hover:text-gold-400">
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="mt-3 font-serif text-3xl font-bold tabular-nums text-navy-900">
        {loading ? '—' : animated}
      </p>
    </div>
  );
}

function BarChartCard({ title, subtitle, items, valueKey, labelKey, barGradient }) {
  const maxVal = Math.max(1, ...items.map((item) => item[valueKey] || 0));

  return (
    <div className="animate-fade-up flex h-full flex-col rounded-xl border border-navy-900/10 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
      <div className="border-b border-navy-900/10 pb-3.5">
        <h2 className="font-serif text-lg font-bold text-navy-900">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-navy-800/65">{subtitle}</p>}
      </div>
      {items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-8 text-xs text-navy-800/55">
          No database records yet.
        </div>
      ) : (
        <div className="mt-4 flex-1 space-y-3.5">
          {items.map((item, idx) => {
            const val = item[valueKey] || 0;
            const pct = Math.max(5, Math.round((val / maxVal) * 100));
            return (
              <div key={idx} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-navy-900 truncate pr-2">
                    {item[labelKey]}
                  </span>
                  <span className="font-semibold tabular-nums text-navy-900 shrink-0">
                    {val}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-ivory overflow-hidden border border-navy-900/5">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ease-out ${barGradient}`}
                    style={{ width: `${val === 0 ? 0 : pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AdminOverviewPage() {
  const { t } = useLanguage();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getAdminDashboard()
      .then((res) => setData(res))
      .finally(() => setLoading(false));
  }, []);

  const ov = data?.overview || {};
  const charts = data?.charts || {};

  const kpiCards = [
    { label: t('admin.totalBooks'), value: ov.totalBooks, icon: BookOpen },
    { label: t('admin.publishedBooks'), value: ov.publishedBooks, icon: CheckCircle2 },
    { label: t('admin.draftBooks'), value: ov.draftBooks, icon: FileEdit },
    { label: t('admin.registeredReaders'), value: ov.registeredReaders, icon: Users },
    { label: t('admin.totalDownloads'), value: ov.totalDownloads, icon: Download },
    { label: t('admin.totalLikes'), value: ov.totalLikes, icon: Heart },
    { label: t('admin.totalReviews'), value: ov.totalReviews, icon: MessageSquare },
    { label: t('admin.totalEnquiries'), value: ov.totalEnquiries, icon: Mail },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow={t('brand.name')}
        title={t('admin.overviewTitle')}
        subtitle="Real-time metrics and publishing analytics directly from Turso SQLite"
        icon={LayoutDashboard}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card, idx) => (
          <AdminKpiCard
            key={card.label}
            label={card.label}
            value={card.value}
            loading={loading}
            icon={card.icon}
            index={idx}
          />
        ))}
      </div>

      <div className="grid items-stretch gap-6 lg:grid-cols-2">
        <BarChartCard
          title={t('admin.monthlyDownloads')}
          subtitle="PDF downloads over the last 6 months"
          items={charts.monthlyDownloads || []}
          labelKey="month"
          valueKey="count"
          barGradient="bg-gradient-to-r from-navy-900 to-navy-700 dark:from-sky-500 dark:to-gold-400"
        />
        <BarChartCard
          title={t('admin.monthlyRegistrations')}
          subtitle="New readers joined over the last 6 months"
          items={charts.monthlyRegistrations || []}
          labelKey="month"
          valueKey="count"
          barGradient="bg-gradient-to-r from-gold-600 to-gold-400"
        />
        <BarChartCard
          title={t('admin.mostDownloadedBooks')}
          subtitle="Top published titles by total PDF downloads"
          items={charts.mostDownloadedBooks || []}
          labelKey="title"
          valueKey="downloadCount"
          barGradient="bg-gradient-to-r from-navy-800 to-gold-500"
        />
        <div className="animate-fade-up flex h-full flex-col rounded-xl border border-navy-900/10 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
          <div className="border-b border-navy-900/10 pb-3.5">
            <h2 className="font-serif text-lg font-bold text-navy-900">
              {t('admin.highestRatedBooks')}
            </h2>
            <p className="mt-0.5 text-xs text-navy-800/65">
              Top published titles by verified reader ratings
            </p>
          </div>
          {(charts.highestRatedBooks || []).length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-8 text-xs text-navy-800/55">
              No rated books yet.
            </div>
          ) : (
            <div className="mt-3 flex-1 divide-y divide-navy-900/10">
              {(charts.highestRatedBooks || []).map((b) => (
                <div key={b._id} className="flex items-center justify-between py-2.5 text-sm">
                  <div className="min-w-0 pr-3">
                    <p className="font-semibold text-navy-900 truncate">{b.title}</p>
                    <p className="text-xs text-navy-800/65">{b.author}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-gold-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-navy-900 shrink-0">
                    <Star className="h-3.5 w-3.5 fill-gold-500 text-gold-500" />
                    {(b.averageRating || 0).toFixed(1)} ({b.reviewCount})
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
