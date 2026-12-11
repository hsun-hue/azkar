# zipformer_p_arabic_v3.1.int8.onnx

The same model as `zipformer_p_arabic_v3.1.onnx` (the three `.part` files joined; SHA-256
6e13abc046e6c27ee805da102c0bf2df4a248dc7bd50375223ef963b291eb8c7), with the weights of its
matrix products stored in 8 bits instead of 32: a quarter of the size, and a quarter of the
memory to read for each half second of audio, so the Android app's own listener runs faster
and lighter on the battery. Its outputs agree with the full model's (first guess the same on
99.6–99.7% of frames on the owner's recordings, and the same counts).

Made with ONNX Runtime 1.32.0, reproducibly (the same bytes every time):

    from onnxruntime.quantization import quantize_dynamic, QuantType
    quantize_dynamic("zipformer_p_arabic_v3.1.onnx", "zipformer_p_arabic_v3.1.int8.onnx",
                     weight_type=QuantType.QInt8, op_types_to_quantize=["MatMul", "Gemm"])

It is a Derivative of Quran-Lab's work, distributed under the same Quran-Lab No-Profit License
1.2 (`LICENSE` in this folder): free, never for sale, and nothing it powers behind a payment or
advertising.
