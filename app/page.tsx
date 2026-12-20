'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Spin } from 'antd';
import { ROUTER_MAP } from './lib/constant';

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    router.replace(ROUTER_MAP['/file_crypto'].path);
  }, [router]);

  return (
    <div className="flex h-full items-center justify-center gap-3">
      <Spin />
      <span>正在进入文件加解密...</span>
    </div>
  );
}
