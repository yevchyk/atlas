import { GalleryScreen, serverGalleryClient } from "./GalleryScreen";

export function GalleryPage() {
  return (
    <main className="page">
      <p>
        <a href="#/">← До гри</a>
      </p>
      <h1>Картки гравців</h1>
      <p className="muted">Істоти, які створили гравці й схвалили модератори. Вони трапляються в лігвах.</p>
      <GalleryScreen client={serverGalleryClient} />
    </main>
  );
}
