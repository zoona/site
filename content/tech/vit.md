---
title: "Vision Transformer (ViT)"
date: 2026-12-14
tags: [딥러닝, 숏폼-학습, 논문, 컴퓨터-비전, transformer]
---


원본은 "Refivu 논문 해설" 계정의 [2026-12-13 릴스](https://www.instagram.com/reels/Dg4dGhlty5E/)다(1분 30초). 다루는 논문은 "An Image is Worth 16x16 Words: Transformers for Image Recognition at Scale"(arXiv:2010.11929)다. 음성을 받아쓴 대본과 게시글 설명을 읽고 썼고 영상 화면은 보지 않았다. 게시글에 따르면 영상은 AI가 논문을 정리해 만든 것이다. 수치는 논문 원문과 대조했다.

영상이 90초라 용어를 설명 없이 지나간다. 아래 절은 영상에 나온 용어를 하나씩 푼 것이고, 용어를 풀려고 영상에 없는 설명을 덧붙인 곳이 있다. Transformer, attention, MLP, embedding(단어를 숫자 목록으로 바꾼 것), encoder와 decoder는 [트랜스포머 동작 원리](/tech/transformer)에 있다.

## 요약

| 항목 | 내용 |
|---|---|
| 주장 | image 분류에 CNN이 꼭 필요하지 않음. image를 조각내 단어처럼 넣으면 표준 Transformer가 분류함 |
| 방법 | image를 16x16 px patch로 자르고, patch마다 vector로 바꿔 Transformer encoder에 거의 그대로 넣음 |
| 조건 | CNN이 가진 inductive bias가 거의 없어서 학습 데이터가 훨씬 많아야 함 |
| 결과 | ImageNet만으로 학습하면 같은 크기 ResNet보다 몇 %p 낮음. JFT-300M으로 사전학습하면 88.55%로 CNN 계열보다 높음 |

![ViT가 image를 분류하는 순서](img/vit/vit-pipeline.svg)

## 영상 구간

| 시각 | 내용 |
|---|---|
| 0:00 | 주장: CNN 없이도 분류 가능, 대신 데이터가 많아야 함 |
| 0:20 | image를 patch로 자르고 vector로 바꿈 |
| 0:31 | position embedding과 class token |
| 0:40 | Transformer encoder에 거의 그대로 넣음, convolution 없음 |
| 0:48 | inductive bias가 없어 공간 관계를 처음부터 배움 |
| 0:58 | ImageNet만으로는 ResNet보다 낮음 |
| 1:05 | JFT-300M으로 사전학습하면 뒤집힘, 88.55% |

0:20 이후 시각은 30초 단위 대본에서 문장 위치로 어림한 값이다.

## image를 token으로 바꾸는 단계

Transformer는 token이 줄지어 들어오는 입력을 받는다. 문장은 단어가 token이다. image는 px가 token이 되면 너무 많다. 224x224 image는 px가 5만 개가 넘고, attention은 모든 token 쌍을 계산하므로 비용이 token 수의 제곱으로 는다.

그래서 image를 16x16 px 조각으로 자른다. 이 조각이 patch다. 224x224 image라면 token이 5만 개에서 196개로 준다. patch 하나가 단어 하나 역할을 한다. 논문 제목의 "16x16 Words"가 이 뜻이다.

patch 하나는 px 값이 격자로 놓인 것이다. 이것을 한 줄로 펼치고 행렬을 한 번 곱해 정해진 길이의 vector로 바꾼다. 문장에서 단어를 embedding으로 바꾸는 단계와 같은 자리다.

## position embedding

attention은 token이 놓인 순서를 보지 않는다. patch를 어떤 순서로 넣어도 계산이 같다. 그대로 두면 모델은 각 patch가 image의 어디에 있던 조각인지 알 수 없다. 그래서 patch vector마다 "몇 번째 자리"를 나타내는 vector를 더한다. 이것이 position embedding이다.

ViT의 position embedding은 사람이 정한 값이 아니라 학습되는 값이다. 처음에는 3번 자리와 4번 자리가 이웃이라는 정보도 없다. 어느 자리끼리 가까운지를 데이터에서 배운다.

## class token

patch들 맨 앞에 patch가 아닌 token을 하나 더 붙인다. 이것이 class token이고 BERT에서 가져온 방식이다. 대본의 "butt처럼"은 "BERT처럼"을 잘못 받아쓴 것이다.

class token은 image의 어느 부분도 아니다. encoder의 층을 지나면서 attention으로 모든 patch의 정보를 모은다. 마지막 층에서 이 자리의 출력 하나만 꺼내 분류기(vector를 받아 라벨별 점수를 내는 마지막 층)에 넣고 image가 무엇인지 맞힌다.

## Transformer encoder

Transformer에는 encoder와 decoder가 있다. decoder는 다음 token을 하나씩 만들어 내는 쪽이고 GPT가 이 구조다. encoder는 입력 전체를 한 번에 읽고 token마다 문맥이 반영된 vector를 내놓는다. 분류는 만들어 낼 것이 없으니 encoder만 쓴다.

영상은 이 encoder를 NLP(자연어 처리)에서 쓰던 것과 거의 그대로 가져왔다고 말한다. encoder 안의 계산은 그대로이고, image를 patch token으로 바꾸는 입력 쪽이 새로 붙은 부분이다.

## CNN과 convolution

CNN은 ViT 이전에 image 분류의 표준이던 구조다. convolution은 작은 필터(예를 들면 3x3)를 image 위에서 한 칸씩 옮겨 가며 같은 계산을 반복하는 연산이다. 필터 하나가 가장자리나 무늬 같은 특징 하나를 찾는다. 층을 쌓으면 작은 특징이 모여 큰 특징이 된다.

ResNet은 층을 매우 깊게 쌓을 수 있게 만든 CNN이고, 영상에서 ViT의 비교 대상이다.

## inductive bias

inductive bias는 모델 구조에 미리 넣어 둔 가정이다. 데이터를 보기 전부터 모델이 "답은 이런 모양일 것"이라고 전제하는 것을 말한다.

CNN에는 image에 관한 가정이 구조로 들어 있다.

- **locality.** 가까운 px끼리 관련이 깊다. 필터가 작은 범위만 보는 것이 이 가정이다. 영상이 말한 것이 이것이다.
- **translation equivariance.** 물체가 image 안에서 옮겨 가면, 필터가 찾아낸 특징의 위치도 그만큼 옮겨 갈 뿐 특징 자체는 달라지지 않는다. 같은 필터를 모든 위치에 쓰는 것이 이 가정이다. 영상에는 안 나오고 논문에 같이 나온다.

가정이 맞으면 적은 데이터로도 잘 배운다. 배울 필요가 없는 것을 구조가 이미 알고 있기 때문이다.

ViT에는 이 가정이 거의 없다. 첫 층부터 모든 patch가 서로를 본다. 어느 patch가 이웃인지, 가까운 것이 더 중요한지를 전부 데이터에서 배워야 한다. 대본의 "patch 길이의 공간관계"는 "patch끼리의 공간 관계"를 잘못 받아쓴 것으로 보인다.

## 사전학습과 데이터 크기

사전학습(pre-training)은 큰 데이터로 먼저 학습해 두는 것이다. 그 뒤 풀려는 문제의 데이터로 조금 더 학습한다. 이 둘째 단계가 fine-tuning이다.

| 데이터셋 | image 수 | 영상에서의 역할 |
|---|---|---|
| ImageNet | 130만 장 | 이것만으로 학습하면 ViT가 ResNet보다 낮음. 최종 정확도를 재는 기준이기도 함 |
| JFT-300M | 3억 300만 장 | 이것으로 사전학습하면 ViT가 앞섬 |

image 수는 논문에 적힌 값이다.

영상의 88.55%는 가장 큰 모델(ViT-H/14)을 JFT-300M으로 사전학습하고 ImageNet으로 fine-tuning한 뒤 잰 ImageNet 정확도다. 논문 표에서 비교 대상인 CNN 계열 모델 둘은 87.54%(BiT-L)와 88.4~88.5%(Noisy Student)다. 차이는 크지 않다.

"몇 퍼센트 포인트"는 정확도 수치의 차이를 말한다. 80%와 77%의 차이가 3 %p다.

영상의 결론은 "convolution이 구조로 해 주던 일을 큰 데이터가 대신했다"이다. 가정을 구조에 넣어 두지 않아도, 데이터가 충분하면 모델이 그 관계를 데이터에서 배워 같은 수준의 정확도를 낸다는 뜻이다. ImageNet 130만 장은 그 관계까지 배우기에 부족했고 JFT-300M은 충분했다는 것이 영상의 설명이다. 데이터가 많을 때 왜 ViT가 CNN보다 오히려 높아지는지는 영상이 말하지 않는다.

## 영상에 없는 내용

논문 원문에서 확인한 것이다.

- **patch 수.** 사전학습 해상도는 224다. 16x16 patch면 가로세로 14개씩 196개가 된다(196은 계산한 값). 모델 이름 ViT-L/16의 16이 patch 크기이고, 88.55%를 낸 ViT-H/14는 14x14 patch를 쓴다.
- **모델 크기.** 이름의 B, L, H는 Base, Large, Huge다. Base는 12층에 parameter(학습되는 숫자) 8,600만 개, Large는 24층에 3억 700만, Huge는 32층에 6억 3,200만이다.
- **중간 크기 데이터.** ImageNet과 JFT-300M 사이에 ImageNet-21k(1,400만 장)가 있다. 논문은 ImageNet에서는 CNN(BiT)이 높고 더 큰 데이터셋에서 ViT가 앞선다고 적었다. 정확히 몇 장부터 뒤집히는지는 논문 그림에만 있어 확인하지 못했다. JFT를 잘라 본 실험에서 ViT-B/32는 ResNet50보다 900만 장에서 훨씬 낮고 9,000만 장 이상에서 높았다.
- **position embedding의 종류.** 2D 위치를 직접 넣는 방식과 1D로 번호만 매기는 방식의 차이가 거의 없었다. position embedding을 아예 빼면 떨어졌다.
- **CNN을 섞은 변형.** 원본 patch 대신 CNN이 뽑은 feature map(필터가 찾은 특징의 격자)을 넣는 hybrid도 논문에 있다. 작은 모델에서 조금 낫고 큰 모델에서는 차이가 없어진다.

미확인: 이 논문(2020년) 이후 적은 데이터로 ViT를 학습시키는 방법이 여럿 나왔다고 알고 있지만 이번에 찾아보지 않았다. "ViT는 3억 장이 있어야 한다"를 지금의 사실로 받아들이면 안 된다.

## 확인 질문

1. image를 px 단위가 아니라 patch 단위로 넣는 이유는 무엇인가요?
2. position embedding이 없으면 모델이 잃는 정보는 무엇인가요?
3. class token은 image의 어느 부분에 해당하나요? 분류는 어느 출력으로 하나요?
4. locality는 어떤 가정인가요? CNN 구조의 어느 부분이 이 가정에 해당하나요?
5. ImageNet만으로 학습한 ViT가 ResNet보다 낮은 이유를 inductive bias로 설명하면 어떻게 되나요?
