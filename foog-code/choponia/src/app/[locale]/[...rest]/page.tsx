import { notFound } from 'next/navigation';

// Nomaʼlum yoʻllar lokalizatsiyalangan 404 sahifasiga tushadi
export default function CatchAll() {
  notFound();
}
