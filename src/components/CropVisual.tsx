import {
  Apple,
  Carrot,
  Flame,
  Flower2,
  Leaf,
  Sprout,
} from 'lucide-react';
import type { CropSeason } from '../types';
import type { TranslationKey } from '../i18n/translations';

export function seasonToTranslationKey(season: CropSeason): TranslationKey {
  switch (season) {
    case 'summer':
      return 'seasonSummer';
    case 'monsoon':
      return 'seasonMonsoon';
    case 'winter':
      return 'seasonWinter';
  }
}

interface CropVisualProps {
  iconKey: string;
  imageUrl?: string;
  alt: string;
  sizeClass?: string;
}

export function CropVisual({
  iconKey,
  imageUrl,
  alt,
  sizeClass = 'w-16 h-16 rounded-2xl',
}: CropVisualProps) {
  if (imageUrl) {
    return (
      <div className={`${sizeClass} bg-[#edf3ed] overflow-hidden shrink-0`}>
        <img
          src={imageUrl}
          alt={alt}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  let Icon = Sprout;
  let iconColor = 'text-green-700';

  switch (iconKey) {
    case 'tomato':
    case 'fruit':
      Icon = Apple;
      iconColor = 'text-green-700';
      break;
    case 'chilli':
      Icon = Flame;
      iconColor = 'text-amber-700';
      break;
    case 'root':
      Icon = Carrot;
      iconColor = 'text-amber-700';
      break;
    case 'brassica':
      Icon = Flower2;
      iconColor = 'text-green-700';
      break;
    case 'leafy':
    case 'pod':
    case 'gourd':
    default:
      Icon = Leaf;
      iconColor = 'text-green-700';
      break;
  }

  return (
    <div
      className={`${sizeClass} bg-[#edf3ed] flex items-center justify-center shrink-0 ${iconColor}`}
    >
      <Icon className="w-7 h-7" aria-hidden="true" />
    </div>
  );
}
