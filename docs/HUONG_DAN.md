# Model Compare – So sánh model IFC (bản 2)

## Cài đặt (một lần, hoặc mỗi khi cập nhật add-in)
1. Đóng Revit.
2. Bấm đúp **Install-ModelCompare.bat**. Script chép add-in đã build sẵn (thư mục `prebuilt`) cho mọi bản Revit từ 2020 đến 2027 đã cài trên máy (kể cả 2026.5). Không cần quyền admin, không cần cài .NET SDK.
3. Mở Revit, nếu được hỏi thì chọn **Always Load**.

## Tự động cập nhật (từ bản 1.3.0)
- Mỗi lần mở Revit (tối đa 6 giờ một lần), add-in hỏi GitHub xem có bản mới không. Có thì tải nền, kiểm tra mã sha256 (sai mã thì xóa), rồi hiện thông báo Windows **"Model Compare update ready"**.
- Bản mới được cài **sau khi bạn đóng Revit** (Revit khóa file DLL khi đang chạy). Không cần quyền admin. Lần mở Revit sau sẽ hiện cửa sổ **What's new** một lần.
- Bản cũ được lưu ở `%LOCALAPPDATA%\ModelCompare\backup` (giữ 3 bản). Nếu chép lỗi, bản cũ được khôi phục. Snapshot, project và cài đặt không bị đụng tới.
- Tab **Add-Ins > Model Compare > Check for Updates**: xem bản đang cài / bản mới nhất, kiểm tra ngay, tải về, bật/tắt tự cập nhật.
- Nhật ký: `%TEMP%\ModelCompareBridge.log` (dòng "update ..." và "updater: ...").
- Bản 1.3.0 phải cài tay một lần (Install-ModelCompare.bat). Từ đó về sau là tự động.

## Dùng hằng ngày
1. Xuất IFC từ Revit cho bản cũ và bản mới, **cùng một thiết lập xuất** (cùng Coordinate Base). Nên tick *Store the IFC GUID in an element parameter after export*.
2. Trong Revit: tab **Add-Ins > Model Compare > Model Compare** (mở http://localhost:48591/app).
   Không có Revit thì chạy **Start-WebApp.bat** (http://localhost:48592/app), chỉ xem được, không Jump được.
3. Chọn file A (cũ) và B (mới), bấm **So sánh**. File khoảng 350 MB mất khoảng 30–60 giây mỗi file.
4. Chọn cấu kiện trong danh sách hoặc click trên 3D, rồi bấm **Jump to Revit** (phím J). Revit mở view `Model_Compare_SectionBox`, đặt Section Box giống hệt trên web (box đang hiện trên web nếu đang bật, nếu không thì quanh cấu kiện cộng khoảng đệm) và chọn sẵn cấu kiện. Cần add-in 2.3.1 trở lên.

## So sánh phiên bản Revit bằng snapshot (không cần xuất IFC)

Snapshot là một file nhỏ (`.mcsnap.json.gz`) do add-in ghi từ model đang mở trong Revit: mọi phần tử model kèm tầng, hộp vị trí, thể tích / diện tích và các tham số.

1. Trong Revit bấm **Model Compare > Snapshot** (có thể gõ ghi chú). Sau mỗi lần **Sync with Central** add-in cũng tự chụp một bản. Từ add-in 2.8.0 file nằm ở `Documents\Model Compare\Snapshots\<dự án>\<model>`. Muốn đổi thư mục (ví dụ thư mục OneDrive dùng chung) hoặc tắt tự chụp, sửa `%APPDATA%\ModelCompare\settings.json`.
2. Trên web bấm **Snapshots**: chọn dự án (cột trái), model (cột giữa), rồi bấm **A** cho bản cũ và **B** cho bản mới, hoặc bấm **Latest vs previous**, rồi bấm **Compare**. A và B luôn là hai phiên bản của cùng một model. Trong hộp thoại có tìm kiếm, sắp xếp, đổi tên, ghi chú và xoá (chuyển vào `_deleted`). Cũng có thể kéo thả file snapshot vào ô A / B.
3. Tab **Model** có cây hiển thị giống Dalux: Model (file chính, từng link) > Bộ môn > Category > Type, và Levels. Bấm con mắt để bật/tắt, bật nhiều mục cùng lúc được (ví dụ Pipes + Ducts), **Only** để chỉ hiện mục đó, lưu preset theo tên; lựa chọn được nhớ theo từng model.
4. Danh sách, bộ lọc, mặt cắt, issue và báo cáo dùng như với IFC. **Jump to Revit** mở section box quanh đúng phần tử (tìm theo UniqueId).

Lưu ý: 3D trên web là hình khối đơn giản hoá lấy từ Revit (phần tử quá nhiều tam giác thì vẽ bằng hộp). Snapshot gồm cả các model link đã tải. Muốn so với phiên bản cloud cũ, mở nó từ Version history trong Revit (mở dạng detached), bấm Snapshot rồi đóng.

## Kiểm tra va chạm (trang Clash)
1. Bấm **Clash** ở góc trên bên trái app. Clash mở ngay trong cùng cửa sổ, model đang mở ở Compare / View vẫn giữ nguyên; nút **Open model** ở mỗi ô dùng lại model đó.
2. Bên trái có 3 ô ARC, CST, MEP: bấm **+ Add IFC** trong đúng ô (hoặc kéo thả file vào ô đó). Các file phải xuất cùng Coordinate Base. File mẫu để thử: `examples/Substation/`.
3. Bấm **Run clash tests**. Bộ test có sẵn: MEP×CST 10 mm, MEP×ARC 25 mm (bỏ trần), ARC×CST 50 mm (mặc định tắt).
4. Bấm một nhóm để xem 3D (đỏ = Item 1, xanh = Item 2), **Jump to Revit** chọn cả hai cấu kiện.
   Section Box trên trang Clash kéo được: nút cam để đẩy/kéo từng mặt, ✥ để di chuyển, ⟲ hoặc **Reset box** để về khung ban đầu. Jump to Revit dùng đúng box đang thấy.
5. Đặt trạng thái, người xử lý, ghi chú. Lần chạy sau: clash còn thì thành Active, clash hết thì tự thành Resolved.
6. **Export Excel** / **PDF report** để gửi các bộ môn.

## Issue nhóm (lưu trên OneDrive / SharePoint, giống Dalux)
- Tạo một thư mục cho dự án trên SharePoint hoặc OneDrive (ví dụ `ModelCompare_Comments/<Dự án>`), share cho team quyền Edit, mỗi người bấm **Sync**.
- Mở tab **Issues** (bên trái), bấm **Choose shared folder** và chọn thư mục đã sync. Sau khi mở lại trình duyệt chỉ cần bấm **Allow access**.
- **+ New issue** (ở tab Issues, panel Details của cấu kiện, hoặc nhóm clash): tiêu đề, mô tả, người phụ trách (Responsible), hạn (Deadline), người cần báo (Notify) và ảnh chụp góc nhìn hiện tại. Camera và mặt cắt được lưu kèm.
- Mỗi issue có số thứ tự (#1, #2...), trạng thái **Active / Resolved / Closed**, nhật ký **Activity** (ai tạo, ai đổi trạng thái / người phụ trách / hạn, ai được báo, các comment) và ô viết comment. Tab **3D** hoặc **Show in 3D** quay về góc nhìn đã lưu, từ đó **Jump to Revit** được. **✉ E-mail** mở Outlook với nội dung tóm tắt (tool không tự gửi mail).
- **☰ Table**: bảng tất cả issue (No., Title, Created, Deadline, Status, Responsible, Created by, Location), bấm tiêu đề cột để sắp xếp, lọc theo trạng thái, người phụ trách, người tạo, hạn (quá hạn / 7 ngày tới / không có hạn), tìm kiếm, nút **Mine**.
- Issue gắn theo IFC GlobalId (issue clash gắn theo nhóm clash), nên vẫn bám đúng ở lần xuất IFC và lần chạy clash sau. Cấu kiện có issue hiện 💬 trong danh sách và trên 3D.
- Mỗi lần tạo/sửa/comment là một file nhỏ riêng trong `<thư mục>/comments/`, không ai sửa file của người khác nên OneDrive không tạo bản xung đột. Thay đổi của người khác hiện ra sau khi OneDrive sync; trang tự đọc lại mỗi 30 giây, hoặc bấm ⟳.
- Chưa chọn thư mục thì issue lưu tạm trong trình duyệt và tự chép vào thư mục khi chọn. **Export / Import** bằng file .json. Báo cáo Excel có sheet **Issues**; PDF có cột issue.
- Mỗi cách mở (file `ModelCompare.html`, localhost:48591, localhost:48592) hỏi chọn thư mục một lần.

## Phím tắt và mẹo
- ↓/↑ hoặc N/P: cấu kiện tiếp/trước. Tick **Tự Jump** để Revit nhảy theo mỗi lần chuyển.
- Ctrl+Click: chọn nhiều, Shift+Click trong danh sách: chọn một dải. Jump với nhiều cấu kiện sẽ tạo một Section Box bao tất cả.
- F: phóng tới cấu kiện đang chọn. Esc: bỏ chọn.
- **Tô màu Revit**: tô các cấu kiện thay đổi trong view SG (xanh: thêm, cam: đổi hình học, tím: đổi thông số). **Xóa màu** để bỏ.
- **Xuất Excel**: 3 sheet gồm tổng hợp, danh sách thay đổi (GUID, ElementId, Δ dịch chuyển) và chi tiết thông số A/B.
- **⚙ Cài đặt**: thông số bỏ qua khi so sánh (mỗi dòng một mẫu), khoảng đệm Section Box, tô màu mỗi lần Jump.

## Cách tìm cấu kiện trong Revit
1. Theo IFC GUID (tham số IfcGUID hoặc GUID mà Revit tạo khi xuất), trong model đang mở và các file link.
2. Theo ElementId (thuộc tính Tag trong IFC), chỉ khi vị trí khớp.
3. Nếu không có (ví dụ cấu kiện đã xóa), Section Box đặt theo tọa độ IFC. Tọa độ được hiệu chỉnh tự động bằng khoảng 40 cấu kiện không đổi làm điểm mốc, nên đúng với Shared, Survey hoặc Internal.

Kết quả của mỗi lần Jump hiện trong bảng Chi tiết. Log của add-in nằm ở `%TEMP%\ModelCompareBridge.log`.

## Cấu trúc thư mục
- `index.html`, `web-ifc-assets/`: web app (chạy offline, không cần internet).
- `ModelCompare.html` (trong thư mục release): cả web app gộp trong 1 file. Bấm đúp là mở bằng Chrome hoặc Edge, gửi cho người khác được. Nút Jump sang Revit chạy khi máy đó đã cài add-in và đang mở Revit.
- `SGValidateRevitBridge/`: mã nguồn add-in Revit.
- `_backup_v1/`: bản cũ trước khi sửa.
