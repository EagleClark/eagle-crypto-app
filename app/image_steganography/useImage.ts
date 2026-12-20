import { RefObject, useEffect, useRef, useState } from "react";
import { GetProp, UploadProps } from 'antd';

export type FileType = Parameters<GetProp<UploadProps, 'beforeUpload'>>[0];

const getBase64 = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(reader.result as string);
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('读取图片失败'));
    };
    reader.readAsDataURL(file);
  });

export function useImage(canvasRef: RefObject<HTMLCanvasElement | null>) {
  const image = useRef<HTMLImageElement | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    image.current = new Image();

    return () => {
      if (image.current) {
        image.current.onload = null;
        image.current.onerror = null;
      }
      image.current = null;
    };
  }, []);

  /**
   * 读取图片并等待其真正绘制到 canvas 后再返回。
   * 旧实现设置 src 后立即返回，用户快速点击“隐写/解析”时可能读到空白画布。
   */
  const loadImage = async (file: Blob): Promise<string> => {
    setLoading(true);

    try {
      const base64 = await getBase64(file);
      const imageElement = image.current ?? (image.current = new Image());

      await new Promise<void>((resolve, reject) => {
        imageElement.onload = () => resolve();
        imageElement.onerror = () => reject(new Error('图片加载失败，请确认文件是有效图片'));
        imageElement.src = base64;
      });

      const canvas = canvasRef.current;
      if (canvas) {
        const width = imageElement.naturalWidth || imageElement.width;
        const height = imageElement.naturalHeight || imageElement.height;
        canvas.width = width;
        canvas.height = height;

        const context = canvas.getContext('2d');
        if (!context) {
          throw new Error('当前环境不支持 Canvas 2D');
        }

        context.clearRect(0, 0, width, height);
        context.drawImage(imageElement, 0, 0, width, height);
      }

      return base64;
    } finally {
      setLoading(false);
    }
  };

  const resetImage = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      canvas.width = 0;
      canvas.height = 0;
    }
  };

  return [image, loadImage, loading, resetImage] as const;
}
