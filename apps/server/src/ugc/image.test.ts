import { describe, expect, it } from "vitest";
import { readImageInfo } from "./image";
import { makeJpegHeader, makePng, makeWebpHeader } from "./test-images";

describe("readImageInfo", () => {
  it("reads PNG, JPEG and WebP sizes from the bytes", () => {
    expect(readImageInfo(makePng(300, 280))).toEqual({ mime: "image/png", width: 300, height: 280 });
    expect(readImageInfo(makeJpegHeader(1024, 768))).toEqual({ mime: "image/jpeg", width: 1024, height: 768 });
    expect(readImageInfo(makeWebpHeader(512, 512))).toEqual({ mime: "image/webp", width: 512, height: 512 });
  });

  it("refuses text, SVG and truncated files", () => {
    expect(readImageInfo(Buffer.from("hello, I am a .png"))).toBeNull();
    expect(
      readImageInfo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')),
    ).toBeNull();
    expect(readImageInfo(makePng(300, 300).subarray(0, 20))).toBeNull();
    expect(readImageInfo(Buffer.from([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
  });

  it("refuses files cut after a valid header", () => {
    const png = makePng(300, 300);
    expect(readImageInfo(png.subarray(0, 33))).toBeNull();
    expect(readImageInfo(png.subarray(0, png.length - 12))).toBeNull(); // no IEND
    const broken = Buffer.from(png);
    broken[40] = (broken[40] as number) ^ 0xff; // damaged chunk: CRC no longer matches
    expect(readImageInfo(broken)).toBeNull();

    const jpeg = makeJpegHeader(800, 600);
    expect(readImageInfo(jpeg.subarray(0, jpeg.length - 2))).toBeNull(); // no end marker
    expect(readImageInfo(jpeg.subarray(0, 41))).toBeNull(); // header only, no scan

    const webp = makeWebpHeader(512, 512);
    expect(readImageInfo(webp.subarray(0, 30))).toBeNull();
    expect(readImageInfo(webp.subarray(0, webp.length - 2))).toBeNull();
  });
});
