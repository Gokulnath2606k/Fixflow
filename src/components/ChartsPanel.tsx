import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Title,
  Tooltip,
} from 'chart.js';
import { Bar, Doughnut, Line } from 'react-chartjs-2';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
);

interface MonthlyPoint {
  label: string;
  requests: number;
  completed: number;
  revenue: number;
}

export function OperationsTrendChart({ data }: { data: MonthlyPoint[] }) {
  return (
    <div className="h-[260px] w-full">
      <Bar
        data={{
          labels: data.map((d) => d.label),
          datasets: [
            {
              label: 'Service Requests',
              data: data.map((d) => d.requests),
              backgroundColor: '#1E40AF',
              borderRadius: 4,
              barThickness: 18,
            },
            {
              label: 'Completed Jobs',
              data: data.map((d) => d.completed),
              backgroundColor: '#60A5FA',
              borderRadius: 4,
              barThickness: 18,
            },
          ],
        }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'top',
              align: 'end',
              labels: { boxWidth: 10, font: { family: 'DM Sans', size: 12 }, color: '#475569' },
            },
          },
          scales: {
            x: { grid: { display: false }, ticks: { color: '#64748B', font: { size: 11 } } },
            y: {
              beginAtZero: true,
              grid: { color: '#F1F5F9' },
              ticks: { color: '#64748B', font: { size: 11 } },
            },
          },
        }}
      />
    </div>
  );
}

export function RevenueLineChart({ data }: { data: MonthlyPoint[] }) {
  return (
    <div className="h-[260px] w-full">
      <Line
        data={{
          labels: data.map((d) => d.label),
          datasets: [
            {
              label: 'Collected Revenue ($)',
              data: data.map((d) => d.revenue),
              borderColor: '#0B192C',
              backgroundColor: 'rgba(30, 64, 175, 0.08)',
              fill: true,
              tension: 0.3,
              pointRadius: 4,
              pointBackgroundColor: '#1D4ED8',
            },
          ],
        }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
          },
          scales: {
            x: { grid: { display: false }, ticks: { color: '#64748B', font: { size: 11 } } },
            y: {
              beginAtZero: true,
              grid: { color: '#F1F5F9' },
              ticks: {
                color: '#64748B',
                font: { size: 11 },
                callback: (v) => `$${Number(v).toLocaleString()}`,
              },
            },
          },
        }}
      />
    </div>
  );
}

export function StatusBreakdownChart({ statusCounts }: { statusCounts: Record<string, number> }) {
  const entries = Object.entries(statusCounts);
  const labels = entries.length ? entries.map(([k]) => k.replace(/_/g, ' ')) : ['No Data'];
  const values = entries.length ? entries.map(([, v]) => v) : [1];
  const palette = ['#1D4ED8', '#0F172A', '#0284C7', '#16A34A', '#D97706', '#64748B', '#DC2626'];

  return (
    <div className="h-[240px] w-full">
      <Doughnut
        data={{
          labels,
          datasets: [
            {
              data: values,
              backgroundColor: entries.length ? palette.slice(0, entries.length) : ['#E2E8F0'],
              borderWidth: 2,
              borderColor: '#FFFFFF',
            },
          ],
        }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          cutout: '66%',
          plugins: {
            legend: {
              position: 'right',
              labels: { boxWidth: 10, padding: 12, color: '#334155', font: { family: 'DM Sans', size: 12 } },
            },
          },
        }}
      />
    </div>
  );
}
