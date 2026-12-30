# Model Compare: hướng dẫn chi tiết

Cho phiên bản 1.7.0 (trong Revit hiện add-in 2.14.7). Có gì mới: [CHANGELOG.md](CHANGELOG.md).

Mới dùng lần đầu? Xem [hướng dẫn từng bước có hình](HUONG_DAN.md) trước.

## Cài đặt
1. Lần đầu: đóng Revit. Các lần cập nhật sau thường không cần đóng (xem mục dưới).
2. Bấm chuột phải vào file zip vừa tải, chọn **Extract All**, rồi bấm đúp **Install-ModelCompare.bat** trong thư mục mới. Bộ cài chép add-in đã build sẵn cho mọi bản Revit từ 2020 đến 2027 đã cài trên máy (kể cả 2026.5). Không cần quyền admin, không cần cài .NET SDK.
3. Mở Revit, nếu được hỏi thì chọn **Always Load**.

## Cập nhật không cần đóng Revit (từ add-in 2.10.0)
- Bấm đúp **Install-ModelCompare.bat** khi Revit đang mở, rồi trong Revit bấm **Add-Ins > Model Compare > Reload**. Nếu bản mới cần đóng Revit, bộ cài sẽ báo.
- Bản mới lỗi thì bản đang chạy vẫn chạy tiếp. Muốn về bản trước: bấm **Reload**, chọn **Go back to version ...**.
- Đang chụp snapshot thì phải đợi xong (hoặc hủy) rồi mới Reload được.

## Show in Web
Chọn cấu kiện trong Revit, bấm **Show in Web**. Web đặt hộp ôm đúng cấu kiện đang chọn. Nếu Section Box trong Revit được tạo cho chính cấu kiện đó thì web dùng luôn hộp của Revit; nếu là hộp cũ của chỗ khác hoặc hộp quá to thì web tự đặt hộp mới, bấm **Use Revit's Section Box** nếu muốn xem theo hộp của Revit. Bấm **Show whole model** để bỏ hộp, cấu kiện vẫn được tô sáng.

## Tự động cập nhật (từ bản 1.3.0)
- Mỗi lần mở Revit (tối đa 6 giờ một lần), add-in hỏi GitHub xem có bản mới không. Có thì tải nền, kiểm tra mã sha256 (sai mã thì xóa), rồi hiện thông báo Windows **"Model Compare update ready"**.
- Bấm **Add-Ins > Model Compare > Check for Updates**, chọn cài: add-in tự tải, tự cài rồi tự Reload. Revit và model vẫn mở, không cần quyền admin. Nếu chưa bấm thì bản đã tải được cài khi bạn đóng Revit. Chỉ khi bản mới đổi phần vỏ mới phải đóng Revit, và add-in sẽ báo. Sau khi cập nhật hiện cửa sổ **What's new** một lần.
- Bản cũ được lưu ở `%LOCALAPPDATA%\ModelCompare\backup` (giữ 3 bản). Nếu chép lỗi, bản cũ được khôi phục. Snapshot, project và cài đặt không bị đụng tới.
- Tab **Add-Ins > Model Compare > Check for Updates**: xem bản đang cài / bản mới nhất, kiểm tra ngay, tải về, bật/tắt tự cập nhật.
- Nhật ký: `ModelCompareBridge.log`, **Bridge Status** cho biết nằm ở đâu (dòng "update ..." và "updater: ...").
- Bản 1.3.0 phải cài tay một lần (Install-ModelCompare.bat). Từ đó về sau là tự động.

## Dùng hằng ngày
1. Xuất IFC từ Revit cho bản cũ và bản mới, **cùng một thiết lập xuất** (cùng Coordinate Base). Nên tick *Store the IFC GUID in an element parameter after export*.
2. Trong Revit: tab **Add-Ins > Model Compare > Model Compare** (mở http://localhost:48591/app).
   Không có Revit thì giải nén `Install-ModelCompare.zip` và bấm đúp **data\web\ModelCompare.html**: xem và so sánh được, không Jump được.
3. Chọn file A (cũ) và B (mới), bấm **Compare**. File khoảng 350 MB mất khoảng 30–60 giây mỗi file.
4. Bấm một thay đổi trong danh sách: web cắt Section Box ôm cấu kiện, hình mới tô đặc, hình cũ viền đỏ, phần còn lại xám mờ. **Show whole model** hoặc Esc để thấy lại cả model; bỏ tick **Box** dưới danh sách nếu không muốn cắt hộp. Chọn cấu kiện trong danh sách hoặc click trên 3D, rồi bấm **Jump to Revit** (phím J). Revit mở view `Model_Compare_SectionBox`, đặt Section Box giống hệt trên web (box đang hiện trên web nếu đang bật, nếu không thì quanh cấu kiện cộng khoảng đệm) và chọn sẵn cấu kiện. Cần add-in 2.3.1 trở lên.
   Từ add-in 2.14.0, Revit cũng xoay theo đúng hướng nhìn trên web (trừ khi view bị khoá). Revit không có phối cảnh và hiện mọi link đang bật, nên hình giống nhau nhưng không trùng từng điểm.

## Các nút nằm ở đâu
Nút ít dùng nằm trong menu. Bấm Esc hoặc bấm ra ngoài để đóng menu.
- **Hàng trên cùng:** Compare / View / Clash, file A và B, **Compare** (mũi tên **▾** bên cạnh có Tolerance và **Several IFC files...** để so nhiều cặp IFC một lúc), **Snapshots**, **Jump to Revit**.
- **Revit ▾:** trạng thái kết nối, Colorize Revit, Clear colours. **Export ▾:** Excel report, PDF report. **Nút bánh răng (⚙):** Settings, Help and shortcuts (phím ?), Panel layout, Focus (H), ẩn/hiện panel, nền sáng/tối.
- **Danh sách:** bấm ô số đếm để chỉ xem loại thay đổi đó, bấm lại để xem tất cả. Ctrl+Click để thêm hoặc bớt một loại. **Filter ▾** mở cây model, bộ môn, category, type và tầng.
- **Trên khung 3D:** **3D view ▾**, Fit, Measure, **Detail**, **Cut ▾**, **Display ▾** (vị trí cũ, cấu kiện không đổi, màu), **Views ▾**, undo / redo.
- **Detail** (Coarse / Medium / Fine, có ở Compare, View và Clash): chọn mức nhẹ hơn để xoay model nặng cho mượt. Kết quả Compare, Clash và Jump không đổi. Khi đo hãy để Fine. Medium và Coarse là hình giản lược từ Fine, không phải mức Coarse / Medium của Revit.

## So sánh phiên bản Revit bằng snapshot (không cần xuất IFC)

Snapshot là một file nhỏ (`.mcsnap.json.gz`) do add-in ghi từ model đang mở trong Revit: mọi phần tử model kèm tầng, hộp vị trí, thể tích / diện tích và các tham số.

1. Mở model trong Revit, trên web bấm **Snapshots > Take snapshot now** (có thể gõ ghi chú trước). Bấm nút **Snapshot** trên tab Add-Ins trong Revit cũng được, kết quả như nhau. Add-in không tự chụp: chỉ chụp khi bạn bấm. Từ add-in 2.8.0 file nằm ở `Documents\Model Compare\Snapshots\<dự án>\<model>`. Muốn đổi thư mục (ví dụ thư mục OneDrive dùng chung) sửa `%APPDATA%\ModelCompare\settings.json`.
2. Trên web bấm **Snapshots**: chọn dự án (cột trái), model (cột giữa), rồi bấm **A** cho bản cũ và **B** cho bản mới, hoặc bấm **Latest vs previous**, rồi bấm **Compare**. A và B luôn là hai phiên bản của cùng một model. Muốn so nhiều model hoặc cả dự án: chọn **Several models** hoặc **All (whole project)** ở hàng Compare phía trên; mỗi model chỉ so với bản cũ của chính nó, kết quả có bảng thay đổi theo model, bấm một model để chỉ xem model đó. Trong hộp thoại có tìm kiếm, sắp xếp, đổi tên, ghi chú và xoá (chuyển vào `_deleted`). Bấm **Take snapshot now**: snapshot chạy nền, Revit vẫn dùng được; hộp thoại hiện %, đang đọc model/link nào, thời gian còn lại (ước tính) và nút **Cancel**. Trước khi chụp có bảng **What to include**: dòng đầu là model đang mở (bỏ tick nếu chỉ muốn lấy link), bỏ tick các link không cần (link chưa tải trong Revit, hoặc không có quyền truy cập, thì không chọn được), tắt **3D shapes** để chụp nhanh hơn (chỉ hộp). Lựa chọn được nhớ theo từng model và dùng cho cả nút Snapshot trong Revit. Add-in không tự chụp: chỉ chụp khi bạn bấm. Cũng có thể kéo thả file snapshot vào ô A / B.
   Nếu A mới hơn B, web sẽ báo: bấm **Swap A and B** để đổi lại. Đóng trang rồi mở lại, bấm **Open the last one again** là mở lại đúng các snapshot lần trước (không dùng cho file IFC).
Trong 3D có **Undo / Redo**: Ctrl+Z, Ctrl+Y (hoặc Ctrl+Shift+Z), hoặc 2 nút ↶ ↷, nhớ tối đa 10 bước mỗi model (mặt cắt, Section Box, hide/isolate/màu, cây Model, bộ lọc, chọn đối tượng; không gồm camera).
3. **Filter ▾** ở panel trái có cây hiển thị giống Dalux: Model (file chính, từng link) > Bộ môn > Category > Type, và Levels. Bấm con mắt để bật/tắt, bật nhiều mục cùng lúc được (ví dụ Pipes + Ducts), **Only** để chỉ hiện mục đó, lưu preset theo tên; lựa chọn được nhớ theo từng model.
4. Danh sách, bộ lọc, mặt cắt, issue và báo cáo dùng như với IFC. **Jump to Revit** mở section box quanh đúng phần tử (tìm theo UniqueId).

**Tên trục lưới** (ví dụ E-2) hiện trong Locations, Clash và báo cáo. Cần chụp snapshot mới: snapshot chụp bằng add-in trước 2.14.5 không có trục lưới.

Lưu ý: 3D trên web là hình khối đơn giản hoá lấy từ Revit (phần tử quá nhiều tam giác thì vẽ bằng hộp). Snapshot rất lớn (hàng trăm MB) vẫn mở được, có thanh tiến độ khi đọc. Nếu model nặng hơn mức card đồ hoạ vẽ mượt (khoảng 8 triệu tam giác), hình 3D được giản lược dần nhưng vẫn giữ hình dạng, không biến thành hộp. Cấu kiện đang chọn, đang isolate hoặc nằm trong Section Box (tối đa 3.000 cấu kiện) hiện đủ chi tiết, và Clash luôn dùng hình đủ chi tiết. Snapshot gồm cả các model link đã tải. Muốn so với phiên bản cloud cũ, mở nó từ Version history trong Revit (mở dạng detached), bấm **Take snapshot now** trên web (hoặc **Snapshot** trong Revit) rồi đóng.

## Kiểm tra va chạm (trang Clash)
1. Bấm **Clash** ở góc trên bên trái app. Clash mở ngay trong cùng cửa sổ, model đang mở ở Compare / View vẫn giữ nguyên; nút **Add the N open models, each to its discipline** đưa từng model đang mở vào đúng bộ môn của nó. Muốn chọn từng model thì bấm **＋** ở dòng bộ môn. Web đoán bộ môn theo tên model; nếu sai, đổi bằng ô chọn cạnh tên model, web nhớ cho lần sau.
2. Bên trái có 3 dòng ARC, CST, MEP: bấm **＋ > Add IFC file(s)** ở đúng dòng (hoặc kéo thả file vào dòng đó). Các file phải xuất cùng Coordinate Base. File mẫu để thử: `examples/Substation/`.
3. Bấm **Run clash tests**. Bộ test có sẵn: MEP×CST 10 mm, MEP×ARC 25 mm (bỏ trần), ARC×CST 50 mm (mặc định tắt). Phòng, không gian, lỗ mở và địa hình không bao giờ được tính. Ô bỏ qua nhận cả tên IFC (IFCCOVERING) và tên category Revit (Ceilings, Cable Trays), cách nhau bằng dấu phẩy.
   Chạy xong, web hiện tổng quan trước: tất cả clash trên 3D và bảng số nhóm, số clash theo **Models**, **Level** hoặc **Type**. Bấm một dòng để lọc danh sách và 3D, bấm lại hoặc **Clear** để bỏ lọc.
4. Bấm một nhóm để xem 3D (đỏ = Item 1, xanh = Item 2), **Jump to Revit** chọn cả hai cấu kiện.
   Section Box trên trang Clash kéo được: nút cam để đẩy/kéo từng mặt, ✥ để di chuyển, ⟲ hoặc **Reset box** để về khung ban đầu. Jump to Revit dùng đúng box đang thấy.
   Nếu cùng một link nằm trong cả hai file (snapshot chụp kèm link), link đó chỉ được tính một lần và web báo rõ. Snapshot chụp không có hình 3D sẽ mượn hình của snapshot khác đang mở; nếu không có thì cấu kiện hiện thành khối hộp.
5. Ở khung Details, đặt trạng thái và chọn bộ môn phải xử lý (ARC, CST, MEP). Muốn ghi chữ, giao cho một người hoặc đặt hạn thì bấm **+ New issue**.
   Muốn đổi nhiều nhóm một lúc: giữ Ctrl hoặc Shift rồi bấm các nhóm, sau đó chọn trạng thái ở Details.
   Lần chạy sau: clash còn thì thành Active, clash hết thì tự thành Resolved. Số của nhóm (G001...) giữ nguyên.
6. **Export ▾ > Excel report** / **PDF report** để gửi các bộ môn. File chỉ có các clash đang hiện trong danh sách.

## Issue nhóm (lưu trên OneDrive / SharePoint, giống Dalux)
- Tạo một thư mục cho dự án trên SharePoint hoặc OneDrive (ví dụ `ModelCompare_Comments/<Dự án>`), share cho team quyền Edit, mỗi người bấm **Sync**.
- Mở tab **Issues** (bên trái), bấm **Choose shared folder** và chọn thư mục đã sync. Sau khi mở lại trình duyệt chỉ cần bấm **Allow access**.
- **+ New issue** (ở tab Issues, panel Details của cấu kiện, hoặc nhóm clash): tiêu đề, người tạo (**Created by**, tên bạn, được nhớ lại), người phải xử lý (**Responsible**), hạn (Deadline), người cần báo (Notify), mô tả và ảnh chụp góc nhìn hiện tại. Camera và mặt cắt được lưu kèm.
- Mỗi issue có số thứ tự (#1, #2...), trạng thái **Active / Resolved / Closed**, nhật ký **Activity** (ai tạo, ai đổi trạng thái / người phụ trách / hạn, ai được báo, các comment) và ô viết comment. Tab **3D** hoặc **Show in 3D** quay về góc nhìn đã lưu, từ đó **Jump to Revit** được. **✉ E-mail** mở Outlook với nội dung tóm tắt (tool không tự gửi mail).
- **Jump to Revit từ issue** dùng đúng box và hướng nhìn đã lưu trong issue, dù trang đang mở chỗ khác. Nếu cấu kiện hoặc clash không còn, Revit vẫn mở đúng box đã lưu.
- Dòng màu xanh trong issue cho biết đang chờ ai: người xử lý sửa xong bấm **Mark resolved**, sau đó người tạo bấm **Approve** (đóng) hoặc **Reject** kèm lý do (mở lại). Tên là tự gõ, không đăng nhập, nên các nút không khóa theo người.
- Ngày luôn ở dạng ngày/tháng/năm. Gõ tay (`2/5/2026`) hoặc bấm nút lịch.
- **☰ Table**: bảng tất cả issue (No., Title, Created, Deadline, Status, Created by, Responsible, Location), bấm tiêu đề cột để sắp xếp, lọc theo trạng thái, người phụ trách, người tạo, hạn (quá hạn / 7 ngày tới / không có hạn), tìm kiếm, nút **Mine**.
- Issue gắn theo IFC GlobalId (issue clash gắn theo nhóm clash), nên vẫn bám đúng ở lần xuất IFC và lần chạy clash sau. Cấu kiện có issue hiện 💬 trong danh sách và trên 3D.
- Mỗi lần tạo/sửa/comment là một file nhỏ riêng trong `<thư mục>/comments/`, không ai sửa file của người khác nên OneDrive không tạo bản xung đột. Thay đổi của người khác hiện ra sau khi OneDrive sync; trang tự đọc lại mỗi 30 giây, hoặc bấm ⟳.
- Chưa chọn thư mục thì issue lưu tạm trong trình duyệt và tự chép vào thư mục khi chọn. **Export / Import** bằng file .json. Báo cáo Excel có sheet **Issues**; PDF có cột issue.
- Mỗi cách mở (file `ModelCompare.html`, localhost:48591) hỏi chọn thư mục một lần.

**Chụp nhẹ hơn (add-in 2.12.0):** file link không đổi phiên bản từ lần chụp trước thì được lấy lại từ snapshot cũ, không đọc lại; model đang mở luôn được đọc đầy đủ. Trước khi lấy lại, add-in đọc thử khoảng 120 phần tử trong link để so; lệch một chỗ là đọc lại cả link. Lần chụp đầu tiên sau khi cài vẫn đọc hết. Muốn luôn đọc lại tất cả: thêm `"reuseLinks": false` vào `settings.json`. Khi bạn đang thao tác trong Revit, add-in tự chia việc nhỏ hơn để Revit đỡ lag.

## Xem chung các bộ môn (Team view, add-in 2.11.0)
Mỗi người chụp snapshot của **model mình** vào cùng một thư mục chung, không cần link file của bộ môn khác.
1. **Thư mục chung:** mọi người đặt `snapshotDir` trong `%APPDATA%\ModelCompare\settings.json` về cùng một thư mục OneDrive / SharePoint đã đồng bộ. Không có Revit thì **Snapshots > Open folder...** đọc được thư mục đó.
2. **Chụp snapshot** như bình thường. Mỗi model nằm trong thư mục con riêng, mỗi lần chụp là một file mới nên không ai ghi đè ai.
3. **Snapshots > chọn project > Team view:** tick các model cần xem (mỗi link trong snapshot có một dòng riêng, model không tick thì không tải), bấm **Open n together**. Bản mới nhất của từng model hiện chung trong View, Model tree có một mục cho mỗi model. Model đang mở trong Revit được đặt đầu tiên; **Jump to Revit** dùng được từ model này. Với phần tử của bộ môn khác, Revit đặt Section Box đúng vị trí (không chọn được phần tử vì nó không có trong model của bạn).
4. Khi đồng nghiệp lưu bản mới, nút **Snapshots** hiện *(n new)* và model được đánh dấu *New*. Mở lại Team view để lấy bản mới.
5. **Toạ độ:** các model được căn theo toạ độ chung (shared coordinates), cần snapshot từ add-in 2.11.0 trở lên. Trong Revit hãy Acquire / Publish Coordinates để mọi model dùng cùng toạ độ chung và cùng hướng Project North. Model chưa có thông tin này sẽ nằm ở gốc riêng của nó và web sẽ báo; model khác hướng Project North được dịch chuyển và xoay về đúng chỗ.

## Locations: xem thay đổi theo chỗ
1. Bấm tab **Locations** bên trái. Các thay đổi nằm gần nhau được gom thành một chỗ: L01, L02...
2. Bấm một chỗ. Web cắt hộp quanh chỗ đó.
3. Bấm **Jump to Revit** ở chỗ đó để mở đúng chỗ trong Revit.
4. Bấm **PDF report** để có file PDF, mỗi chỗ một trang có hình.
5. Muốn gom rộng hoặc hẹp hơn, đổi ô **group ≤ 3 m**.

## Lọc: chỉ xem phần cần xem
- **Filter ▾** phía trên danh sách: bấm con mắt để tắt hoặc bật một model, bộ môn, category, type hoặc tầng. **Reset** để về như cũ.
- Tab **Filters**: lọc theo điều kiện. Ví dụ chỉ xem cửa đi: bấm **+ New filter**, gõ `Category` `=` `Doors`.
- Ô tìm kiếm: gõ không dấu cũng tìm được tên có dấu.
- Bấm **Reset all filters** trong tab Filters để bỏ hết bộ lọc.

## Summary: đếm thay đổi
- Bấm tab **Summary** bên phải để xem số thay đổi theo loại và theo tầng.

## Đo khoảng cách
1. Bấm **Measure** phía trên khung 3D.
2. Bấm điểm đầu (vòng xanh dương), rồi bấm điểm cuối (vòng đỏ). Lại gần góc hoặc cạnh thì điểm tự bắt vào đó.
3. Bấm tiếp để đo thêm. Bấm Esc để thôi đo, các số đo vẫn còn. Phím Enter để đo tiếp.
4. Xóa một số đo: để chuột lên con số rồi bấm ✕. Xóa hết: bấm **Remove measurements**.

## Tick thay đổi đã xem
- Ở Compare, mỗi thay đổi có một ô tick. Dưới danh sách có số đã xem trên tổng số. **✓ and next** (phím R) tick cái đang chọn rồi sang cái chưa xem kế tiếp; **Skip** chỉ chuyển sang, không tick. Chọn nhiều dòng rồi tick một dòng thì tick hết.
- **Hide done** ẩn các dòng đã tick khỏi danh sách, trên 3D vẫn còn.
- Tick chỉ lưu trong trình duyệt trên máy này, không chia sẻ cho người khác. Mở lại đúng hai bản đó thì tick vẫn còn, khi so một model hay so cả dự án đều vậy; cấu kiện bị sửa tiếp ở bản sau thì tính là thay đổi mới, chưa tick.
- **Replaced** là cấu kiện bị xóa rồi vẽ lại đúng chỗ cũ (Revit cấp ID mới). *shape changed* là hình đổi nhưng hộp bao, diện tích và thể tích giữ nguyên, ví dụ lỗ mở dời chỗ; cả hai bản cần chụp có **3D shapes**.

## Unload model cho nhẹ web
- Nút **Models ▾** phía trên danh sách (Compare, View, Team view) liệt kê các model đang mở. Bấm **Unload** thì hình 3D của model đó rời khỏi bộ nhớ; model vẫn nằm trong danh sách, còn đủ cấu kiện, thông số, thay đổi và issue. Bấm **Reload** để hiện lại, không cần Revit hay file.
- Bấm vào cấu kiện của model đã Unload: web hiện khung bao và nút Reload. Jump sang Revit vẫn dùng được.
- Trang Clash có nút **Unload** dưới tên từng model, các clash vẫn còn trong danh sách. Bấm **Run clash tests** thì web tự nạp lại model cần cho lần chạy đó.
- Hình 3D được cất tạm trên ổ đĩa máy này đến khi đóng hoặc tải lại trang. Sau đó mở lại model như bình thường.

## Phím tắt và mẹo
- ↓/↑ hoặc N/P: cấu kiện tiếp/trước. Tick **Auto jump** để Revit nhảy theo mỗi lần chuyển.
- Ctrl+Click: chọn nhiều, Shift+Click trong danh sách: chọn một dải. Jump với nhiều cấu kiện sẽ tạo một Section Box bao tất cả.
- F: phóng tới cấu kiện đang chọn. Esc: bỏ chọn và thấy lại cả model. **?**: bảng hướng dẫn ngắn và phím tắt.
- **Revit ▾ > Colorize Revit**: tô các cấu kiện thay đổi trong view đó (xanh: thêm, cam: đổi hình học, tím: đổi thông số). **Clear colours** để bỏ.
- **Export ▾ > Excel report**: 3 sheet gồm tổng hợp, danh sách thay đổi (GUID, ElementId, cột **What changed**, Δ dịch chuyển) và chi tiết thông số A/B.
- **⚙ > Settings**: **Not counted as a change** (không tính là thay đổi): bấm **+ Add parameter**, mở nhóm (Walls, Pipe Fittings...) hoặc gõ để tìm, rồi tick thông số muốn Compare bỏ qua; bấm ✕ trên thẻ để so sánh lại (nút **Ignore...** ở danh sách Changes gợi ý sẵn; quy tắc tự viết nằm trong **Advanced**), khoảng đệm Section Box, tô màu mỗi lần Jump.

## Cách tìm cấu kiện trong Revit
1. Theo IFC GUID (tham số IfcGUID hoặc GUID mà Revit tạo khi xuất), trong model đang mở và các file link.
2. Theo ElementId (thuộc tính Tag trong IFC), chỉ khi vị trí khớp.
3. Nếu không có (ví dụ cấu kiện đã xóa), Section Box đặt theo tọa độ IFC. Tọa độ được hiệu chỉnh tự động bằng khoảng 40 cấu kiện không đổi làm điểm mốc, nên đúng với Shared, Survey hoặc Internal.

Kết quả của mỗi lần Jump hiện trong bảng Chi tiết. Log của add-in là `ModelCompareBridge.log`, **Bridge Status** cho biết nằm ở đâu.

## Cấu trúc thư mục
File tải về `Install-ModelCompare.zip` có `Install-ModelCompare.bat` và thư mục `data`. Bộ cài chép web vào `%LOCALAPPDATA%\ModelCompare\app` và add-in vào `%APPDATA%\Autodesk\Revit\Addins\<năm>`; cài xong có thể xóa file đã tải. Gói `ModelCompare_<phiên bản>.zip` chỉ để Check for Updates dùng. Trong đó có:
- `index.html`, `web-ifc-assets/`: web app (chạy offline, không cần internet).
- `ModelCompare.html`: cả web app gộp trong 1 file. Bấm đúp là mở bằng Chrome hoặc Edge, gửi cho người khác được. Nút Jump sang Revit chạy khi máy đó đã cài add-in và đang mở Revit: bấm **Revit: enter code** một lần rồi gõ mã trong **Add-Ins > Model Compare > Bridge Status**.
- `prebuilt/`: add-in đã build sẵn cho từng bản Revit.
