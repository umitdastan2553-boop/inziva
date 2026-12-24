import { VenueSoundChannelId } from '../types/menzil';

/**
 * Merkezi ses dosyası haritası.
 *
 * İleride `.ogg` veya başka bir formata geçmek isterseniz yalnızca
 * `DEFAULT_SOUND_EXTENSION` sabitini veya ilgili kanalın dosya adını değiştirmeniz yeterlidir.
 * Tüm dosyalar `public/sounds/` klasöründen servis edilir.
 */
export const SOUND_BASE_PATH = `${import.meta.env.BASE_URL}sounds`;
export const DEFAULT_SOUND_EXTENSION = 'mp3';

function soundUrl(baseName: string, ext = DEFAULT_SOUND_EXTENSION): string {
  return `${SOUND_BASE_PATH}/${baseName}.${ext}`;
}

export interface HybridSoundSpec {
  /** Dosyanın servis edildiği URL (ör. `${BASE_URL}sounds/dergah-ocak.mp3`) */
  url: string;
  /** İsteğe bağlı yedek dosya uzantıları (ör. `.mp3` veya `.wav` yeniden adlandırılırsa) */
  fallbackUrls?: readonly string[];
  /** Kesintisiz döngü için üst üste bindirme (crossfade) süresi (saniye) */
  crossfadeSec: number;
  /** Kanal başına ince seviye dengeleme çarpanı */
  gainTrim: number;
  /** Dosya sonundaki sessizlik/sönüş kısmını otomatik kırpıp aktif müzik sonunda crossfade yap */
  trimTrailingSilence?: boolean;
}

export const HYBRID_SOUND_MANIFEST: Record<VenueSoundChannelId, HybridSoundSpec> = {
  // Dergâh (Hücre)
  dergah_hearth: {
    url: soundUrl('dergah-ocak'),
    crossfadeSec: 1.85,
    gainTrim: 0.95,
  },
  dergah_zikir: {
    url: soundUrl('dogu-ritim'),
    fallbackUrls: [`${SOUND_BASE_PATH}/dogu-ritim.wav`, `${SOUND_BASE_PATH}/dogu-ritim.mp3.wav`],
    crossfadeSec: 2.2,
    gainTrim: 0.82,
    trimTrailingSilence: true,
  },
  dergah_window_rain: {
    url: soundUrl('dergah-yagmur'),
    crossfadeSec: 1.85,
    gainTrim: 0.92,
  },
  dergah_room_wood: {
    url: soundUrl('dergah-sukunet'),
    crossfadeSec: 1.8,
    gainTrim: 0.88,
  },

  // Mağara
  magara_fire: {
    url: soundUrl('magara-mesale'),
    crossfadeSec: 1.85,
    gainTrim: 0.95,
  },
  magara_drip: {
    url: soundUrl('magara-damla'),
    crossfadeSec: 1.7,
    gainTrim: 0.92,
  },
  magara_wind: {
    url: soundUrl('magara-ruzgar'),
    crossfadeSec: 2.0,
    gainTrim: 0.92,
  },
  magara_birds: {
    url: soundUrl('magara-karga'),
    crossfadeSec: 1.6,
    gainTrim: 0.9,
  },
  magara_wildlife: {
    url: soundUrl('magara-yaban'),
    crossfadeSec: 1.85,
    gainTrim: 0.9,
  },

  // Ağaç Gölgesi
  agac_fountain: {
    url: soundUrl('agac-cesme'),
    crossfadeSec: 1.9,
    gainTrim: 0.94,
  },
  agac_leaves: {
    url: soundUrl('agac-yaprak'),
    crossfadeSec: 1.9,
    gainTrim: 0.92,
  },
  agac_birds: {
    url: soundUrl('agac-kus'),
    crossfadeSec: 1.65,
    gainTrim: 0.9,
  },
  agac_insects: {
    url: soundUrl('agac-bocek'),
    crossfadeSec: 1.85,
    gainTrim: 0.88,
  },

  // Çöl İnzivası
  col_wind: {
    url: soundUrl('col-ruzgar'),
    crossfadeSec: 2.0,
    gainTrim: 0.92,
  },
  col_fire: {
    url: soundUrl('col-ates'),
    crossfadeSec: 1.85,
    gainTrim: 0.94,
  },
  col_bell: {
    url: soundUrl('col-kervan'),
    crossfadeSec: 1.8,
    gainTrim: 0.85,
  },
  col_ney: {
    url: soundUrl('ney-nefes'),
    fallbackUrls: [`${SOUND_BASE_PATH}/ney-nefes.wav`, `${SOUND_BASE_PATH}/ney-nefes.mp3.wav`],
    crossfadeSec: 1.8,
    gainTrim: 0.58,
  },

  // Yürüyüş
  walking_wind: {
    url: soundUrl('yuruyus-ruzgar'),
    crossfadeSec: 1.9,
    gainTrim: 0.92,
  },
  walking_steps: {
    url: soundUrl('yuruyus-adim'),
    crossfadeSec: 1.5,
    gainTrim: 0.95,
  },
  walking_birds: {
    url: soundUrl('yuruyus-kus'),
    crossfadeSec: 1.65,
    gainTrim: 0.9,
  },
};
