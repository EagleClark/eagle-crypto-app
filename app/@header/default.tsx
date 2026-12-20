'use client';

import { usePathname } from 'next/navigation';
import { ROUTER_MAP } from '../lib/constant';
import { useTheme } from '../lib/store/theme';

export default function Header() {
  const pathname = usePathname();
  const { theme } = useTheme();
  const route = ROUTER_MAP[pathname as keyof typeof ROUTER_MAP];

  return (
    <div
      className="h-12 flex items-center px-6 text-lg font-medium"
      style={{ backgroundColor: theme === 'light' ? '#ffffff' : '#001529' }}
    >
      {route?.title || 'eagle-crypto-app'}
    </div>
  );
}
