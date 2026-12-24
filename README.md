# Model Compare

**See what changed in your Revit model, then jump straight to that place in Revit.**

Xem model Revit đã đổi gì giữa hai lần, rồi nhảy đúng tới chỗ đó trong Revit.

## [⬇ Download / Tải về](https://github.com/khai65kdec-art/model-compare/releases/latest/download/Install-ModelCompare.zip)

| English | Tiếng Việt |
|---|---|
| 1. Download the zip with the link above. | 1. Bấm link trên để tải file zip. |
| 2. Right-click it, choose **Extract All**. | 2. Bấm chuột phải vào file, chọn **Extract All**. |
| 3. In the new folder, double-click **Install-ModelCompare**. | 3. Trong thư mục mới, bấm đúp **Install-ModelCompare**. |
| 4. Open Revit, choose **Always Load** if it asks. | 4. Mở Revit, nếu được hỏi thì chọn **Always Load**. |

Free. Revit 2020 to 2027, Windows 10 or 11, Chrome or Edge. No admin rights needed.

**Guide with a picture for each step:** [English](docs/GUIDE.md) ([PDF](docs/ModelCompare_UserGuide.pdf)) · **Hướng dẫn có hình từng bước:** [Tiếng Việt](docs/HUONG_DAN.md) ([PDF](docs/ModelCompare_HuongDan.pdf))

<!-- docs/images/demo-jump-revit.gif: screenshots of real Revit and the web app, sample model only (no project or company names).
     docs/images/demo.gif (in docs/TECHNICAL.md): run  node scripts/make-demo-gif.cjs
     Style: dim everything except the point of the step, and give each red frame an arrow and a short label. -->
<img src="docs/images/demo-jump-revit.gif" alt="Take a snapshot on the web page before and after a change, compare, Jump to Revit opens a 3D view with a Section Box around the changed column" width="960">

## What it does / Làm được gì
- **Compare:** shows what was added, deleted or changed between two versions. *So sánh hai bản, thấy ngay chỗ thêm, xóa, sửa.*
- **Jump to Revit:** one click opens that place in Revit. *Bấm một cái là Revit mở đúng chỗ đó.*
- **Tick as checked:** know what you have looked at and what is left. *Đánh dấu chỗ đã xem, biết còn lại bao nhiêu.*
- **Clash:** finds where architecture, structure and services run into each other. *Tìm chỗ các bộ môn đâm vào nhau.*

Your model stays on your PC and is not uploaded anywhere. *Model nằm trên máy bạn, không gửi đi đâu.*

## Good to know / Cần biết
- **Already installed?** In Revit click **Check for Updates**. *Đã cài rồi thì bấm **Check for Updates** trong Revit.*
- **Windows or your antivirus warns?** The files are not signed yet. [Check the download](docs/TECHNICAL.md#install-details) first; on a company PC, ask IT. *Windows hoặc phần mềm diệt virus cảnh báo vì file chưa có chữ ký số. Máy công ty thì hỏi IT.*
- **Something wrong, or an idea?** [Tell us here](../../issues/new/choose). *Gặp lỗi hoặc có góp ý thì [gửi ở đây](../../issues/new/choose).*

**More:** [every feature](docs/GUIDE_DETAILS.md) ([tiếng Việt](docs/HUONG_DAN_CHI_TIET.md)) · [technical details, limits, sample files](docs/TECHNICAL.md) · [what is new](docs/CHANGELOG.md)

## License
The web app in this repository is open source: **MIT**, see [LICENSE](LICENSE). Copyright (c) 2026 Khai Nguyen Sy. The Revit add-in is free but closed source: **EULA**, see `EULA.txt` in the download. Bundled libraries keep their own licenses: [docs/THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md).

Autodesk and Revit are trademarks of Autodesk, Inc. Model Compare is not made or endorsed by Autodesk.

## Support / Ủng hộ
Model Compare is free. If it saves you time, you can support its development by a bank transfer:
Công cụ này miễn phí. Nếu thấy hữu ích, bạn có thể ủng hộ tác giả qua chuyển khoản:

- Bank Name: Military Commercial Joint Stock Bank (MB Bank)
- Account Holder: NGUYEN SY KHAI
- Account Number: 999262002
- SWIFT Code: MSCBVNVX
- Receiving Currency: VND
- Note: If sending via Wise, please select VND as the receiving currency.

VietQR (Vietnam):

<img src="docs/images/donate-qr.png" alt="VietQR donate" width="300">
