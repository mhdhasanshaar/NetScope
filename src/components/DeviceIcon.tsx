import {
  Camera,
  Cpu,
  Gamepad2,
  HelpCircle,
  Laptop,
  Monitor,
  Printer,
  Router,
  Server,
  Smartphone,
  Tablet,
  Tv,
} from 'lucide-react';
import type { DeviceType } from '../types/netscope';

interface DeviceIconProps {
  type: DeviceType;
  className?: string;
}

export function DeviceIcon({ type, className = 'h-5 w-5' }: DeviceIconProps) {
  switch (type) {
    case 'router':
      return <Router className={className} />;
    case 'smartphone':
      return <Smartphone className={className} />;
    case 'laptop':
      return <Laptop className={className} />;
    case 'desktop':
      return <Monitor className={className} />;
    case 'tablet':
      return <Tablet className={className} />;
    case 'tv':
      return <Tv className={className} />;
    case 'console':
      return <Gamepad2 className={className} />;
    case 'printer':
      return <Printer className={className} />;
    case 'camera':
      return <Camera className={className} />;
    case 'iot':
      return <Cpu className={className} />;
    case 'server':
      return <Server className={className} />;
    default:
      return <HelpCircle className={className} />;
  }
}
