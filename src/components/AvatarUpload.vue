<template>
  <div class="avatar-upload">
    <div
      class="avatar-preview"
      :style="previewStyle"
      :title="$gettext('Click to change photo')"
      role="button"
      tabindex="0"
      :aria-label="$gettext('Change photo')"
      @click="fileInput?.click()"
      @keydown.enter.prevent="fileInput?.click()"
      @keydown.space.prevent="fileInput?.click()"
    >
      <img v-if="modelValue" :src="modelValue" class="avatar-img" />
      <span v-else class="avatar-initials">{{ initials }}</span>
      <div class="avatar-overlay">
        <oc-icon name="camera" size="small" color="#fff" />
      </div>
    </div>

    <oc-button
      v-if="modelValue"
      appearance="raw"
      class="avatar-remove"
      :aria-label="$gettext('Remove photo')"
      @click="$emit('update:modelValue', '')"
    >
      <oc-icon name="close" size="small" />
    </oc-button>

    <span v-if="uploadError" class="avatar-error">{{ uploadError }}</span>
    <span v-else class="avatar-hint">{{ $gettext('Max. 256 × 256 px · JPEG, PNG, WebP') }}</span>

    <input
      ref="fileInput"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      class="avatar-file-input"
      @change="onFile"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useGettext } from 'vue3-gettext'

const props = defineProps<{
  modelValue: string // data URI or empty
  displayName: string
}>()

const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

const { $gettext } = useGettext()
const fileInput = ref<HTMLInputElement | null>(null)

const palette = [
  '#0063BE',
  '#006F67',
  '#9B4D00',
  '#7B2D8B',
  '#C31F39',
  '#00647A',
  '#4A6741',
  '#7A4700',
  '#2B5EA7',
  '#8A3B6B'
]

function stringToColor(str: string): string {
  let hash = 0
  for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash)
  return palette[Math.abs(hash) % palette.length]
}

const initials = computed(() => {
  const parts = props.displayName.trim().split(/\s+/)
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  return props.displayName.slice(0, 2).toUpperCase()
})

const previewStyle = computed(() => {
  if (props.modelValue) return {}
  return { backgroundColor: stringToColor(props.displayName || '?') }
})

const uploadError = ref('')

function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // Reset input so the same file can be selected again
  input.value = ''
  if (!file) return

  uploadError.value = ''

  // Choose output format: preserve alpha for PNG/WebP, use JPEG otherwise
  const hasAlpha = file.type === 'image/png' || file.type === 'image/webp'
  const outMime = hasAlpha ? 'image/png' : 'image/jpeg'

  const reader = new FileReader()
  reader.onerror = () => {
    uploadError.value = $gettext('Could not read file.')
  }
  reader.onload = (e) => {
    const dataUrl = e.target?.result as string
    const img = new Image()
    img.onerror = () => {
      uploadError.value = $gettext('Invalid image file.')
    }
    img.onload = () => {
      const MAX = 256
      const scale = Math.min(1, MAX / Math.max(img.width, img.height))
      const w = Math.round(img.width * scale)
      const h = Math.round(img.height * scale)
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        uploadError.value = $gettext('Could not process image.')
        return
      }
      ctx.drawImage(img, 0, 0, w, h)
      emit('update:modelValue', canvas.toDataURL(outMime, 0.9))
    }
    img.src = dataUrl
  }
  reader.readAsDataURL(file)
}
</script>

<style scoped>
.avatar-upload {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.25rem;
  position: relative;
}

.avatar-preview {
  width: 6rem;
  height: 6rem;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  cursor: pointer;
  position: relative;
  flex-shrink: 0;
}

.avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.avatar-initials {
  font-size: 2rem;
  font-weight: 700;
  color: #fff;
  line-height: 1;
}

.avatar-overlay {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.15s;
}

.avatar-preview:hover .avatar-overlay {
  opacity: 1;
}

.avatar-remove {
  font-size: 0.75rem;
  color: var(--oc-color-swatch-danger-default);
}

.avatar-hint {
  font-size: 0.72rem;
  color: var(--oc-color-text-muted);
  text-align: center;
  line-height: 1.4;
}

.avatar-error {
  font-size: 0.72rem;
  color: var(--oc-color-swatch-danger-default);
  text-align: center;
  line-height: 1.4;
}

.avatar-file-input {
  display: none;
}
</style>
