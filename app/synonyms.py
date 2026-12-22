"""Từ đời thường -> cách viết trong luật.

Mỗi mục: các cách nói của người dùng, rồi các cụm tương ứng trong văn bản luật. Khi câu hỏi có một cách nói
bên trái, đoạn luật chứa bất kỳ cụm nào bên phải (hoặc chính cách nói đó) được coi là khớp. Chỉ thêm những cặp
cùng nghĩa hoặc rất gần nghĩa: cặp sai làm bot trích nhầm điều luật. Sửa xong phải chạy lại
`python -m eval.retrieval`.
"""

from __future__ import annotations

SYNONYMS: list[tuple[tuple[str, ...], tuple[str, ...]]] = [
    # Cách diễn đạt mức, hạn
    (("tối đa", "nhiều nhất"), ("không quá", "tối đa")),
    (("tối thiểu", "ít nhất"), ("ít nhất", "tối thiểu")),
    # Viết tắt
    (("bhxh",), ("bảo hiểm xã hội",)),
    (("bhtn",), ("bảo hiểm thất nghiệp",)),
    (("hđlđ",), ("hợp đồng lao động",)),
    (("nlđ", "nhân viên", "công nhân", "người làm công"), ("người lao động",)),
    (("nsdlđ", "chủ lao động", "sếp"), ("người sử dụng lao động",)),
    # Chấm dứt hợp đồng, kỷ luật
    (("đuổi việc", "đuổi"), ("sa thải", "đơn phương chấm dứt hợp đồng")),
    (("cho nghỉ việc", "cho thôi việc", "buộc thôi việc", "bị nghỉ việc"),
     ("đơn phương chấm dứt hợp đồng", "sa thải")),
    (("xin nghỉ việc", "nghỉ việc", "nghỉ ngang"),
     ("đơn phương chấm dứt hợp đồng", "chấm dứt hợp đồng lao động")),
    (("nghỉ không phép", "nghỉ làm không phép", "tự ý nghỉ", "bỏ việc"), ("tự ý bỏ việc",)),
    (("trái luật", "vô lý", "vô cớ", "sai luật"), ("trái pháp luật",)),
    (("đền bù", "đền"), ("bồi thường",)),
    (("cắt giảm nhân sự", "cắt giảm lao động", "giảm biên chế"), ("thay đổi cơ cấu", "mất việc làm")),
    (("phạt tiền",), ("phạt tiền, cắt lương",)),
    # Nghỉ ngơi, làm thêm
    (("nghỉ phép năm", "nghỉ phép", "phép năm", "ngày phép"), ("nghỉ hằng năm",)),
    (("tăng ca", "làm ngoài giờ", "làm quá giờ", "ot"), ("làm thêm giờ",)),
    (("nghỉ trưa", "nghỉ giải lao"), ("nghỉ giữa giờ",)),
    (("mỗi tuần", "hàng tuần", "một tuần"), ("hằng tuần", "mỗi tuần")),
    (("hàng tháng",), ("hằng tháng",)),
    (("hàng năm",), ("hằng năm",)),
    (("ngày lễ", "dịp lễ"), ("nghỉ lễ",)),
    (("tết nguyên đán", "tết âm lịch", "tết ta"), ("tết âm lịch",)),
    (("chủ nhật", "cuối tuần"), ("ngày nghỉ hằng tuần",)),
    (("cưới vợ", "cưới chồng", "nghỉ cưới", "đám cưới", "cưới"), ("kết hôn",)),
    (("bố mẹ mất", "bố mất", "mẹ mất", "cha mẹ mất", "đám tang"), ("mẹ đẻ", "cha đẻ")),
    (("làm lâu năm", "lâu năm"), ("thâm niên",)),
    # Lương
    (("trừ lương", "cắt lương"), ("khấu trừ tiền lương", "cắt lương")),
    (("chậm trả lương", "trả lương chậm", "chậm lương", "nợ lương"),
     ("trả lương đúng hạn", "trả lương chậm")),
    (("ứng lương",), ("tạm ứng tiền lương",)),
    (("lương tối thiểu vùng", "lương tối thiểu"), ("mức lương tối thiểu",)),
    (("lương thử việc",), ("tiền lương thử việc", "tiền lương của người lao động trong thời gian thử việc")),
    (("lương tháng 13",), ("thưởng",)),
    # Giao kết, giấy tờ
    (("bằng gốc", "giấy tờ gốc", "giữ bằng"), ("bản chính giấy tờ",)),
    (("chuyển sang làm công việc khác", "sang làm công việc khác", "chuyển công việc", "điều chuyển"),
     ("làm công việc khác so với hợp đồng",)),
    (("giúp việc nhà", "ô sin", "osin"), ("giúp việc gia đình",)),
    (("trẻ em", "trẻ", "vị thành niên"), ("chưa thành niên", "chưa đủ 15 tuổi")),
    (("miễn giấy phép",), ("không thuộc diện cấp giấy phép",)),
    # Thai sản, bảo hiểm
    (("mang bầu", "có bầu", "bà bầu", "có thai"), ("mang thai",)),
    (("sinh đẻ", "đẻ con", "đẻ", "sinh em bé"), ("sinh con",)),
    (("vợ đẻ", "vợ sinh"), ("vợ sinh con",)),
    (("nghỉ ốm", "ốm", "bị bệnh"), ("ốm đau",)),
    (("mai táng phí", "tiền mai táng", "tiền ma chay"), ("trợ cấp mai táng",)),
    (("rút bảo hiểm xã hội", "rút bảo hiểm", "rút bhxh"), ("hưởng bảo hiểm xã hội",)),
    (("về hưu",), ("nghỉ hưu",)),
]
