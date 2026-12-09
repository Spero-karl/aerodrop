import React from 'react';
import {
  FileArchive,
  FileCode2,
  FileText,
  Film,
  Image as ImageIcon,
  Laptop,
  Monitor,
  Music,
  Package,
  Smartphone,
  Tablet,
} from 'lucide-react';
import type { FileCategory } from '../utils/transferProtocol';

export const DeviceOSIcon: React.FC<{ os: string; className?: string }> = ({
  os,
  className = 'h-5 w-5',
}) => {
  switch (os) {
    case 'android':
    case 'ios':
      return <Smartphone className={className} aria-hidden="true" />;
    case 'mac':
      return <Laptop className={className} aria-hidden="true" />;
    case 'windows':
    case 'linux':
      return <Monitor className={className} aria-hidden="true" />;
    default:
      return <Tablet className={className} aria-hidden="true" />;
  }
};

export function formatOSLabel(os: string): string {
  switch (os) {
    case 'android':
      return 'Android';
    case 'ios':
      return 'iPhone / iPad';
    case 'windows':
      return 'PC Windows';
    case 'mac':
      return 'Mac';
    case 'linux':
      return 'PC Linux';
    default:
      return 'Navigateur';
  }
}

export const FileTypeIcon: React.FC<{ category: FileCategory; className?: string }> = ({
  category,
  className = 'h-5 w-5',
}) => {
  switch (category) {
    case 'video':
      return <Film className={className} aria-hidden="true" />;
    case 'image':
      return <ImageIcon className={className} aria-hidden="true" />;
    case 'audio':
      return <Music className={className} aria-hidden="true" />;
    case 'app':
      return <Package className={className} aria-hidden="true" />;
    case 'archive':
      return <FileArchive className={className} aria-hidden="true" />;
    case 'document':
      return <FileText className={className} aria-hidden="true" />;
    default:
      return <FileCode2 className={className} aria-hidden="true" />;
  }
};
