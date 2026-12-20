'use client';

import React, { useMemo } from 'react';
import { Select } from 'antd';

export interface SelectableAlgorithm {
  id: string;
  name: string;
  secure: boolean;
}

interface AlgorithmSelectProps {
  algorithms: readonly SelectableAlgorithm[];
  value: string;
  onChange: (algorithmId: string) => void;
  testId?: string;
}

export default function AlgorithmSelect({
  algorithms,
  value,
  onChange,
  testId,
}: AlgorithmSelectProps) {
  const options = useMemo(() => {
    const secureOptions = algorithms
      .filter((algorithm) => algorithm.secure)
      .map((algorithm) => ({
        value: algorithm.id,
        label: `${algorithm.name}（安全）`,
      }));

    const insecureOptions = algorithms
      .filter((algorithm) => !algorithm.secure)
      .map((algorithm) => ({
        value: algorithm.id,
        label: `${algorithm.name}（不安全）`,
      }));

    return [
      {
        label: '安全算法（推荐）',
        options: secureOptions,
      },
      {
        label: '不安全算法（仅教学 / 兼容旧数据）',
        options: insecureOptions,
      },
    ].filter((group) => group.options.length > 0);
  }, [algorithms]);

  return (
    <div data-testid={testId}>
      <Select
        aria-label="选择加解密算法"
        size="large"
        style={{ width: '100%' }}
        value={value}
        onChange={onChange}
        options={options}
        optionLabelProp="label"
        popupMatchSelectWidth={false}
      />
    </div>
  );
}
